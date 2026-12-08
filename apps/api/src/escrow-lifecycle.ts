// Cardano Preprod 9-State Escrow Lifecycle & On-Demand Reconciliation Service (DP03)
// Derives authoritative escrow state strictly from PostgreSQL + Cardano Preprod chain status.
// Never treats a wallet signature alone as completed settlement.

import type { EscrowLifecycleState, EscrowLifecycleSummary } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import type { EscrowConfig } from "./actions.ts";
import {
  reconcileAction,
  type ChainPort,
  type SettlementSucceededHook,
} from "./chain-actions.ts";
import type { ExecuteTransaction } from "./execute.ts";
import { getOwnedProcurement, getOwnerWallet } from "./owner-scope.ts";

const TX_HASH_RE = /^[0-9a-f]{64}$/;
const PREPROD_EXPLORER_BASE = "https://preprod.cardanoscan.io/transaction/";

function explorerUrlFor(txHash: string | null): string | null {
  if (!txHash || !TX_HASH_RE.test(txHash)) return null;
  return `${PREPROD_EXPLORER_BASE}${txHash}`;
}

function parsePayloadField(canonicalPayload: string | null, key: string): string | null {
  if (!canonicalPayload) return null;
  try {
    const parsed = JSON.parse(canonicalPayload) as Record<string, unknown>;
    const val = parsed[key];
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export interface EscrowLifecycleDeps {
  escrow?: EscrowConfig;
  chain?: ChainPort;
  transaction?: ExecuteTransaction;
  onSettlementSucceeded?: SettlementSucceededHook;
}

export async function getEscrowLifecycle(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  deps: EscrowLifecycleDeps,
  liveCheck?: {
    txHash: string;
    confirmations: number | null;
    blockHeight: number | null;
    confirmed: boolean;
    reconciledAt: string;
  },
): Promise<EscrowLifecycleSummary> {
  const procId = procurementId.toLowerCase();
  const wallet = await getOwnerWallet(db, ownerId);

  const actionsRes = await db.query(
    `SELECT id, action_type, status, external_ref, canonical_payload, updated_at
       FROM actions
      WHERE procurement_id = $1 AND owner_id = $2
        AND action_type IN ('ESCROW_LOCK', 'ESCROW_RELEASE', 'ESCROW_REFUND')
      ORDER BY updated_at DESC`,
    [procId, ownerId],
  );
  const actions = actionsRes.rows as Array<{
    id: string;
    action_type: "ESCROW_LOCK" | "ESCROW_RELEASE" | "ESCROW_REFUND";
    status: string;
    external_ref: string | null;
    canonical_payload: string | null;
  }>;

  const lockAction =
    actions.find((a) => a.action_type === "ESCROW_LOCK" && a.status === "SUCCEEDED") ??
    actions.find((a) => a.action_type === "ESCROW_LOCK" && (a.status === "EXECUTING" || a.status === "UNKNOWN")) ??
    actions.find((a) => a.action_type === "ESCROW_LOCK" && (a.status === "APPROVED" || a.status === "PENDING_APPROVAL")) ??
    actions.find((a) => a.action_type === "ESCROW_LOCK") ??
    null;

  const settlementAction =
    actions.find(
      (a) =>
        (a.action_type === "ESCROW_RELEASE" || a.action_type === "ESCROW_REFUND") &&
        a.status === "SUCCEEDED",
    ) ??
    actions.find(
      (a) =>
        (a.action_type === "ESCROW_RELEASE" || a.action_type === "ESCROW_REFUND") &&
        (a.status === "EXECUTING" || a.status === "UNKNOWN"),
    ) ??
    actions.find(
      (a) =>
        (a.action_type === "ESCROW_RELEASE" || a.action_type === "ESCROW_REFUND") &&
        (a.status === "APPROVED" || a.status === "PENDING_APPROVAL"),
    ) ??
    actions.find((a) => a.action_type === "ESCROW_RELEASE" || a.action_type === "ESCROW_REFUND") ??
    null;

  const chainRes = await db.query(
    `SELECT c.id, c.tx_hash, c.kind, c.status, c.escrow_utxo_ref
       FROM chain_transactions c
       JOIN actions a ON c.tx_hash = a.external_ref
      WHERE a.procurement_id = $1 AND a.owner_id = $2
        AND c.chain = 'cardano' AND c.network = 'preprod'
      ORDER BY a.updated_at DESC`,
    [procId, ownerId],
  );
  const chainRows = chainRes.rows as Array<{
    tx_hash: string;
    kind: string;
    status: string;
    escrow_utxo_ref: string | null;
  }>;

  const lockTx =
    chainRows.find((r) => r.kind === "ESCROW_LOCK" && r.status === "CONFIRMED") ??
    chainRows.find((r) => r.kind === "ESCROW_LOCK") ??
    null;
  const settlementTx =
    chainRows.find((r) => (r.kind === "ESCROW_RELEASE" || r.kind === "ESCROW_REFUND") && r.status === "CONFIRMED") ??
    chainRows.find((r) => r.kind === "ESCROW_RELEASE" || r.kind === "ESCROW_REFUND") ??
    null;

  const lockTxHash =
    (lockTx?.tx_hash && TX_HASH_RE.test(lockTx.tx_hash) ? lockTx.tx_hash : null) ??
    (lockAction?.external_ref && TX_HASH_RE.test(lockAction.external_ref) ? lockAction.external_ref : null);
  const settlementTxHash =
    (settlementTx?.tx_hash && TX_HASH_RE.test(settlementTx.tx_hash) ? settlementTx.tx_hash : null) ??
    (settlementAction?.external_ref && TX_HASH_RE.test(settlementAction.external_ref)
      ? settlementAction.external_ref
      : null);

  const payloadSource = settlementAction?.canonical_payload ?? lockAction?.canonical_payload ?? null;
  const supplierPayee = parsePayloadField(payloadSource, "payee_address");
  const scriptAddress = parsePayloadField(payloadSource, "escrow_script_address") ?? deps.escrow?.scriptAddress ?? null;
  const lockedAmountTada = parsePayloadField(payloadSource, "escrow_amount_tada") ?? deps.escrow?.amountTada ?? null;

  // Determine exact authoritative 9-state lifecycle
  let state: EscrowLifecycleState;
  let failureReason: string | null = null;
  let verifiedOnChain = false;

  if (settlementAction?.status === "SUCCEEDED" && settlementTx?.status === "CONFIRMED") {
    state = settlementAction.action_type === "ESCROW_REFUND" ? "REFUNDED" : "RELEASED";
    verifiedOnChain = true;
  } else if (settlementAction?.status === "UNKNOWN") {
    state = "AWAITING_BLOCKCHAIN_CONFIRMATION";
  } else if (settlementAction?.status === "EXECUTING") {
    state = "TRANSACTION_SUBMITTED";
  } else if (settlementAction?.status === "FAILED") {
    state = "FAILED";
    failureReason = `${settlementAction.action_type} transaction failed or expired before on-chain confirmation.`;
  } else if (
    settlementAction &&
    (settlementAction.status === "PENDING_APPROVAL" || settlementAction.status === "APPROVED")
  ) {
    state = "AWAITING_RELEASE_AUTHORIZATION";
  } else if (lockAction?.status === "SUCCEEDED" && lockTx?.status === "CONFIRMED") {
    state = "ESCROW_LOCKED";
    verifiedOnChain = true;
  } else if (lockAction?.status === "UNKNOWN") {
    state = "AWAITING_BLOCKCHAIN_CONFIRMATION";
  } else if (lockAction?.status === "EXECUTING") {
    state = "TRANSACTION_SUBMITTED";
  } else if (lockAction?.status === "FAILED") {
    state = "FAILED";
    failureReason = "ESCROW_LOCK transaction failed or expired before on-chain confirmation.";
  } else if (wallet === null) {
    state = "AWAITING_WALLET_CONNECTION";
  } else {
    state = "AWAITING_BUYER_AUTHORIZATION";
  }

  if (liveCheck?.confirmed && (liveCheck.txHash === settlementTxHash || liveCheck.txHash === lockTxHash)) {
    verifiedOnChain = true;
  }

  return {
    procurement_id: procId,
    state,
    network: "preprod",
    script_address: scriptAddress,
    locked_amount_tada: lockedAmountTada,
    buyer_address: wallet?.owner_address ?? null,
    supplier_payee_address: supplierPayee,
    lock_action_id: lockAction?.id ?? null,
    lock_tx_hash: lockTxHash,
    lock_explorer_url: explorerUrlFor(lockTxHash),
    lock_utxo_ref: lockTx?.escrow_utxo_ref ?? null,
    settlement_action_id: settlementAction?.id ?? null,
    settlement_kind: settlementAction
      ? (settlementAction.action_type as "ESCROW_RELEASE" | "ESCROW_REFUND")
      : null,
    settlement_tx_hash: settlementTxHash,
    settlement_explorer_url: explorerUrlFor(settlementTxHash),
    confirmations: liveCheck?.confirmations ?? null,
    block_height: liveCheck?.blockHeight ?? null,
    verified_on_chain: verifiedOnChain,
    reconciled_at: liveCheck?.reconciledAt ?? null,
    failure_reason: failureReason,
  };
}

export async function reconcileProcurementEscrow(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  deps: EscrowLifecycleDeps,
  now: Date = new Date(),
): Promise<
  | { ok: true; lifecycle: EscrowLifecycleSummary; reconciled_count: number }
  | { ok: false; status: number; error: string; message: string }
> {
  const procId = procurementId.toLowerCase();
  const owned = await getOwnedProcurement(db, ownerId, procId);
  if (!owned) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Procurement not found for owner." };
  }

  let reconciledCount = 0;

  if (deps.chain && deps.transaction) {
    const openRes = await db.query(
      `SELECT id
         FROM actions
        WHERE procurement_id = $1 AND owner_id = $2
          AND action_type IN ('ESCROW_LOCK', 'ESCROW_RELEASE', 'ESCROW_REFUND')
          AND status IN ('EXECUTING', 'UNKNOWN')`,
      [procId, ownerId],
    );
    for (const row of openRes.rows) {
      const actionId = row.id as string;
      const outcome = await reconcileAction(
        {
          transaction: deps.transaction,
          chain: deps.chain,
          onSettlementSucceeded: deps.onSettlementSucceeded,
        },
        { actionId },
        now,
      );
      if (outcome.ok && (outcome.status === "SUCCEEDED" || outcome.status === "FAILED")) {
        reconciledCount += 1;
      }
    }
  }

  // Compute current lifecycle and optionally check live confirmation count/block height on Preprod
  const baseLifecycle = await getEscrowLifecycle(db, ownerId, procId, deps);
  const latestHash = baseLifecycle.settlement_tx_hash ?? baseLifecycle.lock_tx_hash;
  if (deps.chain && latestHash) {
    try {
      const status = await deps.chain.getTxStatus(latestHash);
      if (status.status === "confirmed") {
        const enriched = await getEscrowLifecycle(db, ownerId, procId, deps, {
          txHash: latestHash,
          confirmations: status.confirmations,
          blockHeight: status.blockHeight,
          confirmed: true,
          reconciledAt: now.toISOString(),
        });
        return { ok: true, lifecycle: enriched, reconciled_count: reconciledCount };
      }
      if (status.status === "found") {
        const enriched = await getEscrowLifecycle(db, ownerId, procId, deps, {
          txHash: latestHash,
          confirmations: status.confirmations,
          blockHeight: status.blockHeight ?? null,
          confirmed: false,
          reconciledAt: now.toISOString(),
        });
        return { ok: true, lifecycle: enriched, reconciled_count: reconciledCount };
      }
    } catch {
      // Fail safely without mutating DB state if Blockfrost is temporarily unreachable
    }
  }

  return {
    ok: true,
    lifecycle: { ...baseLifecycle, reconciled_at: now.toISOString() },
    reconciled_count: reconciledCount,
  };
}
