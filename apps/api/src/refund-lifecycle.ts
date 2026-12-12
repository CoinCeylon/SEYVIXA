// Workstream 1 — Complete Cardano Preprod Refund Lifecycle State Machine (Proposed D85).
// Implements the explicit refund lifecycle:
//   DEADLINE_PENDING -> REFUND_ELIGIBLE -> TX_BUILT -> SIGNED -> SUBMITTED
//   -> CONFIRMING -> CONFIRMED -> RECORDED -> RECEIPT_ISSUED
//
// Explicit failure & conflict states:
//   - ESCROW_ALREADY_RELEASED (terminal: cannot refund an already released escrow)
//   - INSUFFICIENT_FEE_OR_UTXO (retryable from REFUND_ELIGIBLE once wallet funded)
//   - TX_REJECTED (on-chain script/validation failure; retryable from REFUND_ELIGIBLE)
//   - TX_EXPIRED (validity window elapsed without confirmation; retryable from REFUND_ELIGIBLE)
//   - NETWORK_TIMEOUT (transient; stays reconcilable without building a second tx)
//   - ROLLED_BACK (chain reorg dropped confirmations; returns to SUBMITTED or TX_EXPIRED)
//
// Security & Concurrency Rules:
//   - Testnet (Cardano Preprod) only; never mainnet, never real funds.
//   - Enforces explicit transaction fee ceiling (MAX_ESCROW_TX_FEE_LOVELACE = 5,000,000 lovelace).
//   - Prevents double-refund and release-vs-refund races via idempotency keys and PostgreSQL
//     row-level locking (`SELECT ... FOR UPDATE`) when bound to a database transaction.
//   - Partial failures after submission before DB commit reconcile strictly from chain using the
//     persisted txHash — never building a second transaction while the first is in flight.
//   - Never claims LIVE for emulated/devnet runs (provenance is explicitly "LIVE" | "EMULATED").

import { MAX_ESCROW_TX_FEE_LOVELACE } from "./chain-actions.ts";
import type { Queryable } from "./agent-auth.ts";

export type RefundLifecycleStage =
  | "DEADLINE_PENDING"
  | "REFUND_ELIGIBLE"
  | "TX_BUILT"
  | "SIGNED"
  | "SUBMITTED"
  | "CONFIRMING"
  | "CONFIRMED"
  | "RECORDED"
  | "RECEIPT_ISSUED"
  | "ESCROW_ALREADY_RELEASED"
  | "INSUFFICIENT_FEE_OR_UTXO"
  | "TX_REJECTED"
  | "TX_EXPIRED"
  | "NETWORK_TIMEOUT"
  | "ROLLED_BACK";

export type RefundProvenance = "LIVE" | "EMULATED";

export const DEFAULT_REQUIRED_CONFIRMATIONS = 2;

export const ALLOWED_REFUND_TRANSITIONS: Readonly<
  Record<RefundLifecycleStage, readonly RefundLifecycleStage[]>
> = {
  DEADLINE_PENDING: ["REFUND_ELIGIBLE", "ESCROW_ALREADY_RELEASED"],
  REFUND_ELIGIBLE: ["TX_BUILT", "INSUFFICIENT_FEE_OR_UTXO", "ESCROW_ALREADY_RELEASED"],
  TX_BUILT: ["SIGNED", "TX_EXPIRED", "ESCROW_ALREADY_RELEASED"],
  SIGNED: ["SUBMITTED", "TX_EXPIRED", "TX_REJECTED", "NETWORK_TIMEOUT", "ESCROW_ALREADY_RELEASED"],
  SUBMITTED: ["CONFIRMING", "CONFIRMED", "TX_REJECTED", "TX_EXPIRED", "NETWORK_TIMEOUT", "ROLLED_BACK"],
  CONFIRMING: ["CONFIRMED", "ROLLED_BACK", "TX_REJECTED", "NETWORK_TIMEOUT"],
  CONFIRMED: ["RECORDED", "ROLLED_BACK"],
  RECORDED: ["RECEIPT_ISSUED"],
  RECEIPT_ISSUED: [],
  ESCROW_ALREADY_RELEASED: [],
  INSUFFICIENT_FEE_OR_UTXO: ["REFUND_ELIGIBLE"],
  TX_REJECTED: ["REFUND_ELIGIBLE"],
  TX_EXPIRED: ["REFUND_ELIGIBLE"],
  NETWORK_TIMEOUT: ["SUBMITTED", "CONFIRMING", "CONFIRMED", "TX_EXPIRED", "TX_REJECTED"],
  ROLLED_BACK: ["SUBMITTED", "CONFIRMING", "TX_EXPIRED", "REFUND_ELIGIBLE"],
};

export interface RefundTransitionEvent {
  readonly from: RefundLifecycleStage;
  readonly to: RefundLifecycleStage;
  readonly at: string;
  readonly reason: string;
  readonly idempotencyKey?: string;
  readonly txHash?: string | null;
  readonly confirmations?: number;
  readonly blockHeight?: number | null;
}

export interface RefundLifecycleState {
  readonly procurementId: string;
  readonly escrowUtxoRef: string;
  readonly network: "preprod";
  readonly provenance: RefundProvenance;
  readonly stage: RefundLifecycleStage;
  readonly refundDeadlineIso: string;
  readonly requiredConfirmations: number;
  readonly maxFeeLovelace: bigint;
  /** Optional pinned buyer payment key hash (56-hex); when set, TX_BUILT/SIGNED fail closed on destination mismatch. */
  readonly expectedBuyerKeyHash: string | null;
  readonly unsignedTxCbor: string | null;
  readonly signedTxCbor: string | null;
  readonly txHash: string | null;
  readonly validUntilIso: string | null;
  readonly feeLovelace: bigint | null;
  readonly confirmations: number;
  readonly blockHeight: number | null;
  readonly receiptId: string | null;
  readonly lastError: string | null;
  readonly processedIdempotencyKeys: readonly string[];
  readonly events: readonly RefundTransitionEvent[];
}

export type RefundTransitionResult =
  | { readonly ok: true; readonly state: RefundLifecycleState; readonly repeated: boolean }
  | { readonly ok: false; readonly code: string; readonly message: string };

const HEX_64_RE = /^[0-9a-f]{64}$/;

export function createInitialRefundState(input: {
  readonly procurementId: string;
  readonly escrowUtxoRef: string;
  readonly refundDeadlineIso: string;
  readonly provenance: RefundProvenance;
  readonly requiredConfirmations?: number;
  readonly maxFeeLovelace?: bigint;
  readonly expectedBuyerKeyHash?: string;
  readonly now?: Date;
}): RefundLifecycleState {
  const now = input.now ?? new Date();
  const deadlineMs = Date.parse(input.refundDeadlineIso);
  if (!Number.isFinite(deadlineMs)) {
    throw new Error("Invalid refundDeadlineIso");
  }
  const initialStage: RefundLifecycleStage =
    now.getTime() > deadlineMs ? "REFUND_ELIGIBLE" : "DEADLINE_PENDING";
  return {
    procurementId: input.procurementId,
    escrowUtxoRef: input.escrowUtxoRef,
    network: "preprod",
    provenance: input.provenance,
    stage: initialStage,
    refundDeadlineIso: input.refundDeadlineIso,
    requiredConfirmations: input.requiredConfirmations ?? DEFAULT_REQUIRED_CONFIRMATIONS,
    maxFeeLovelace: input.maxFeeLovelace ?? MAX_ESCROW_TX_FEE_LOVELACE,
    expectedBuyerKeyHash: input.expectedBuyerKeyHash ? input.expectedBuyerKeyHash.trim().toLowerCase() : null,
    unsignedTxCbor: null,
    signedTxCbor: null,
    txHash: null,
    validUntilIso: null,
    feeLovelace: null,
    confirmations: 0,
    blockHeight: null,
    receiptId: null,
    lastError: null,
    processedIdempotencyKeys: [],
    events: [],
  };
}

export function canTransitionRefund(from: RefundLifecycleStage, to: RefundLifecycleStage): boolean {
  return ALLOWED_REFUND_TRANSITIONS[from].includes(to);
}

/**
 * Pure deterministic state-machine transition with explicit guard checks for:
 * - deadline eligibility
 * - fee ceiling (D85 / D72)
 * - tx hash & confirmation depth
 * - idempotency replay
 * - chain rollback/reorg detection
 */
export function advanceRefundState(
  state: RefundLifecycleState,
  input: {
    readonly target: RefundLifecycleStage;
    readonly reason: string;
    readonly idempotencyKey?: string;
    readonly now?: Date;
    readonly unsignedTxCbor?: string;
    readonly signedTxCbor?: string;
    readonly txHash?: string;
    readonly validUntilIso?: string;
    readonly feeLovelace?: bigint;
    readonly destinationKeyHash?: string;
    readonly confirmations?: number;
    readonly blockHeight?: number;
    readonly receiptId?: string;
    readonly errorCode?: string;
  },
): RefundTransitionResult {
  const now = input.now ?? new Date();

  // Idempotent replay: if this exact idempotencyKey was already applied and matches target, return no-op.
  if (input.idempotencyKey && state.processedIdempotencyKeys.includes(input.idempotencyKey)) {
    const prior = state.events.find((e) => e.idempotencyKey === input.idempotencyKey);
    if (prior && prior.to === input.target) {
      return { ok: true, state, repeated: true };
    }
    return {
      ok: false,
      code: "IDEMPOTENCY_CONFLICT",
      message: `Idempotency key "${input.idempotencyKey}" already used for transition to ${prior?.to ?? "unknown"}.`,
    };
  }

  if (!canTransitionRefund(state.stage, input.target)) {
    return {
      ok: false,
      code: "ILLEGAL_REFUND_TRANSITION",
      message: `Illegal refund transition: ${state.stage} -> ${input.target}.`,
    };
  }

  // Guard: deadline must be strictly elapsed before becoming REFUND_ELIGIBLE.
  if (input.target === "REFUND_ELIGIBLE") {
    const deadlineMs = Date.parse(state.refundDeadlineIso);
    if (now.getTime() <= deadlineMs) {
      return {
        ok: false,
        code: "REFUND_DEADLINE_NOT_REACHED",
        message: `Refund deadline (${state.refundDeadlineIso}) has not elapsed yet.`,
      };
    }
  }

  // Guard: TX_BUILT requires unsigned CBOR, valid expiry, and fee within pinned ceiling.
  if (input.target === "TX_BUILT") {
    if (!input.unsignedTxCbor || input.unsignedTxCbor.trim().length === 0) {
      return { ok: false, code: "MISSING_UNSIGNED_TX", message: "TX_BUILT requires unsignedTxCbor." };
    }
    if (!input.validUntilIso || !Number.isFinite(Date.parse(input.validUntilIso))) {
      return { ok: false, code: "INVALID_VALIDITY_WINDOW", message: "TX_BUILT requires valid validUntilIso." };
    }
    if (input.feeLovelace === undefined || input.feeLovelace <= 0n || input.feeLovelace > state.maxFeeLovelace) {
      return {
        ok: false,
        code: "FEE_EXCEEDS_CAP",
        message: `Refund fee (${String(input.feeLovelace ?? 0n)} lovelace) exceeds pinned ceiling (${String(state.maxFeeLovelace)} lovelace).`,
      };
    }
    if (
      state.expectedBuyerKeyHash !== null &&
      input.destinationKeyHash?.trim().toLowerCase() !== state.expectedBuyerKeyHash
    ) {
      return {
        ok: false,
        code: "WRONG_DESTINATION",
        message: "Refund destination key hash does not match the escrow buyer key hash (fail closed).",
      };
    }
  }

  // Guard: SIGNED requires signedTxCbor and 64-hex txHash.
  if (input.target === "SIGNED") {
    const hash = input.txHash?.trim().toLowerCase() ?? "";
    if (!input.signedTxCbor || !HEX_64_RE.test(hash)) {
      return { ok: false, code: "INVALID_SIGNED_TX", message: "SIGNED requires signedTxCbor and 64-hex txHash." };
    }
    if (input.feeLovelace !== undefined && (input.feeLovelace <= 0n || input.feeLovelace > state.maxFeeLovelace)) {
      return {
        ok: false,
        code: "FEE_EXCEEDS_CAP",
        message: `Signed refund fee (${String(input.feeLovelace)} lovelace) exceeds pinned ceiling (${String(state.maxFeeLovelace)} lovelace).`,
      };
    }
    if (
      state.expectedBuyerKeyHash !== null &&
      input.destinationKeyHash !== undefined &&
      input.destinationKeyHash.trim().toLowerCase() !== state.expectedBuyerKeyHash
    ) {
      return {
        ok: false,
        code: "WRONG_DESTINATION",
        message: "Signed refund destination key hash does not match the escrow buyer key hash (fail closed).",
      };
    }
  }

  // Guard: SUBMITTED must never swap txHash if one was already signed.
  if (input.target === "SUBMITTED") {
    const hash = (input.txHash ?? state.txHash ?? "").trim().toLowerCase();
    if (!HEX_64_RE.test(hash)) {
      return { ok: false, code: "MISSING_TX_HASH", message: "SUBMITTED requires a 64-hex txHash." };
    }
    if (state.txHash && state.txHash !== hash) {
      return {
        ok: false,
        code: "TX_HASH_MISMATCH",
        message: "Resubmitted refund txHash differs from the previously signed txHash.",
      };
    }
  }

  // Guard: CONFIRMING / CONFIRMED enforce confirmation depth.
  if (input.target === "CONFIRMING") {
    const depth = input.confirmations ?? 0;
    if (depth < 0) {
      return { ok: false, code: "INVALID_CONFIRMATIONS", message: "Confirmations must be >= 0." };
    }
  }
  if (input.target === "CONFIRMED") {
    const depth = input.confirmations ?? 0;
    if (depth < state.requiredConfirmations) {
      return {
        ok: false,
        code: "INSUFFICIENT_CONFIRMATIONS",
        message: `Need at least ${state.requiredConfirmations} confirmations, got ${depth}.`,
      };
    }
  }

  // Guard: RECEIPT_ISSUED requires a receiptId.
  if (input.target === "RECEIPT_ISSUED" && (!input.receiptId || input.receiptId.trim().length === 0)) {
    return { ok: false, code: "MISSING_RECEIPT_ID", message: "RECEIPT_ISSUED requires receiptId." };
  }

  const nextTxHash =
    input.target === "REFUND_ELIGIBLE" &&
    (state.stage === "TX_EXPIRED" || state.stage === "TX_REJECTED" || state.stage === "INSUFFICIENT_FEE_OR_UTXO")
      ? null
      : (input.txHash?.trim().toLowerCase() ?? state.txHash);

  const event: RefundTransitionEvent = {
    from: state.stage,
    to: input.target,
    at: now.toISOString(),
    reason: input.reason,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    txHash: nextTxHash,
    ...(input.confirmations !== undefined ? { confirmations: input.confirmations } : {}),
    ...(input.blockHeight !== undefined ? { blockHeight: input.blockHeight } : {}),
  };

  const nextState: RefundLifecycleState = {
    ...state,
    stage: input.target,
    unsignedTxCbor: input.unsignedTxCbor ?? (nextTxHash === null ? null : state.unsignedTxCbor),
    signedTxCbor: input.signedTxCbor ?? (nextTxHash === null ? null : state.signedTxCbor),
    txHash: nextTxHash,
    validUntilIso: input.validUntilIso ?? (nextTxHash === null ? null : state.validUntilIso),
    feeLovelace: input.feeLovelace ?? (nextTxHash === null ? null : state.feeLovelace),
    confirmations:
      input.target === "ROLLED_BACK"
        ? 0
        : (input.confirmations ?? state.confirmations),
    blockHeight:
      input.target === "ROLLED_BACK"
        ? null
        : (input.blockHeight ?? state.blockHeight),
    receiptId: input.receiptId ?? state.receiptId,
    lastError:
      input.errorCode ??
      (input.target === "CONFIRMED" || input.target === "RECORDED" || input.target === "RECEIPT_ISSUED"
        ? null
        : state.lastError),
    processedIdempotencyKeys: input.idempotencyKey
      ? [...state.processedIdempotencyKeys, input.idempotencyKey]
      : state.processedIdempotencyKeys,
    events: [...state.events, event],
  };

  return { ok: true, state: nextState, repeated: false };
}

export interface ChainRefundObservation {
  readonly status: "confirmed" | "found" | "not_found" | "rejected" | "timeout";
  readonly confirmations?: number;
  readonly blockHeight?: number;
  readonly escrowSpentByRelease?: boolean;
  readonly reason?: string;
}

/**
 * Reconciles an in-flight or partially-committed refund strictly from chain evidence.
 * Handles:
 * - partial failure after chain submit before DB commit
 * - chain rollback / reorg (previously confirming/confirmed tx disappears or depth drops to 0)
 * - validity window expiry
 * - escrow already spent by a competing release transaction
 * - transient network timeout (never marks terminal FAILED on timeout)
 */
export function reconcileRefundFromChain(
  state: RefundLifecycleState,
  observation: ChainRefundObservation,
  now: Date = new Date(),
): RefundTransitionResult {
  if (observation.escrowSpentByRelease && canTransitionRefund(state.stage, "ESCROW_ALREADY_RELEASED")) {
    return advanceRefundState(state, {
      target: "ESCROW_ALREADY_RELEASED",
      reason: "On-chain escrow UTxO was already spent by a release transaction.",
      errorCode: "ESCROW_ALREADY_RELEASED",
      now,
    });
  }

  if (observation.status === "timeout") {
    return advanceRefundState(state, {
      target: "NETWORK_TIMEOUT",
      reason: observation.reason ?? "Chain indexer timed out; state preserved for safe retry.",
      errorCode: "NETWORK_TIMEOUT",
      now,
    });
  }

  if (observation.status === "rejected") {
    return advanceRefundState(state, {
      target: "TX_REJECTED",
      reason: observation.reason ?? "Transaction rejected by Cardano script validation.",
      errorCode: "TX_REJECTED",
      now,
    });
  }

  if (observation.status === "confirmed") {
    const confirmations = observation.confirmations ?? state.requiredConfirmations;
    if (confirmations >= state.requiredConfirmations) {
      return advanceRefundState(state, {
        target: "CONFIRMED",
        reason: `Refund confirmed on-chain at block ${String(observation.blockHeight ?? 0)} (${confirmations} confirmations).`,
        confirmations,
        blockHeight: observation.blockHeight,
        now,
      });
    }
    return advanceRefundState(state, {
      target: "CONFIRMING",
      reason: `Refund found on-chain with ${confirmations}/${state.requiredConfirmations} confirmations.`,
      confirmations,
      blockHeight: observation.blockHeight,
      now,
    });
  }

  if (observation.status === "found") {
    const confirmations = observation.confirmations ?? 1;
    // Detect rollback if confirmation depth dropped below previously observed confirmations.
    if (state.confirmations > 0 && confirmations < state.confirmations) {
      return advanceRefundState(state, {
        target: "ROLLED_BACK",
        reason: `Chain rollback detected: confirmations dropped from ${state.confirmations} to ${confirmations}.`,
        errorCode: "CHAIN_ROLLBACK",
        now,
      });
    }
    if (confirmations >= state.requiredConfirmations) {
      return advanceRefundState(state, {
        target: "CONFIRMED",
        reason: `Refund reached required confirmation depth (${confirmations}).`,
        confirmations,
        blockHeight: observation.blockHeight,
        now,
      });
    }
    return advanceRefundState(state, {
      target: "CONFIRMING",
      reason: `Refund awaiting confirmation depth (${confirmations}/${state.requiredConfirmations}).`,
      confirmations,
      blockHeight: observation.blockHeight,
      now,
    });
  }

  // observation.status === "not_found"
  // If we previously saw the tx in a block (CONFIRMING or CONFIRMED), disappearance means a chain reorg/rollback.
  if (state.stage === "CONFIRMING" || state.stage === "CONFIRMED") {
    return advanceRefundState(state, {
      target: "ROLLED_BACK",
      reason: "Previously observed refund tx disappeared from chain (reorg/rollback).",
      errorCode: "CHAIN_ROLLBACK",
      now,
    });
  }

  const validUntilMs = state.validUntilIso ? Date.parse(state.validUntilIso) : NaN;
  if (Number.isFinite(validUntilMs) && now.getTime() >= validUntilMs) {
    return advanceRefundState(state, {
      target: "TX_EXPIRED",
      reason: `Refund tx not found and validity window (${state.validUntilIso}) elapsed.`,
      errorCode: "TX_EXPIRED",
      now,
    });
  }

  return {
    ok: true,
    state: {
      ...state,
      lastError: "NOT_FOUND_WINDOW_OPEN_RESUBMIT_SAFE",
    },
    repeated: true,
  };
}

/**
 * Atomic PostgreSQL settlement-claim guard for concurrent double-refund and release-vs-refund races.
 * Locks all settlement actions for the procurement (`SELECT ... FOR UPDATE`) so exactly ONE
 * settlement (`ESCROW_RELEASE` or `ESCROW_REFUND`) can transition into `EXECUTING`/`UNKNOWN`/`SUCCEEDED`.
 */
export async function claimExclusiveSettlementSlot(
  tx: Queryable,
  input: {
    readonly procurementId: string;
    readonly actionId: string;
    readonly actionType: "ESCROW_RELEASE" | "ESCROW_REFUND";
  },
): Promise<{ readonly ok: true } | { readonly ok: false; readonly conflictType: "DOUBLE_REFUND" | "ALREADY_RELEASED" | "CONCURRENT_SETTLEMENT" }> {
  const locked = await tx.query(
    `SELECT id, action_type, status
       FROM actions
      WHERE procurement_id = $1
        AND action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')
      ORDER BY id ASC
      FOR UPDATE`,
    [input.procurementId],
  );

  for (const row of locked.rows) {
    const id = String(row.id);
    const type = String(row.action_type);
    const status = String(row.status);
    if (id === input.actionId) continue;
    if (status === "EXECUTING" || status === "UNKNOWN" || status === "SUCCEEDED") {
      if (type === "ESCROW_RELEASE") {
        return { ok: false, conflictType: "ALREADY_RELEASED" };
      }
      if (input.actionType === "ESCROW_REFUND" && type === "ESCROW_REFUND") {
        return { ok: false, conflictType: "DOUBLE_REFUND" };
      }
      return { ok: false, conflictType: "CONCURRENT_SETTLEMENT" };
    }
  }

  return { ok: true };
}
