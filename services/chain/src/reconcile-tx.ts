// T7.7 — Chain reconciliation for P0-6 (Blueprint Section 6.2 "Closing the time-of-check/time-of-use gap",
// Section 6.7; Guide Section 6 T7.7; DV1 bundle).
//
// Prototype boundary: Cardano Preprod testnet only (test ADA has no monetary value).
// Looks up a stored transaction ID from an interrupted execution (`EXECUTING` / `UNKNOWN`)
// and determines the safe reconciliation outcome without EVER building a second transaction:
//   - confirmed on-chain                           -> `confirmed` (mark SUCCEEDED)
//   - found in block, below confirmation depth     -> `pending_on_chain` (keep waiting)
//   - not_found & validity window still open       -> `resubmit_safe` (identical resubmit only)
//   - not_found & validity window expired          -> `failed` (safe to mark FAILED)
//   - valid_contract === false                     -> `failed` (`contract_validation_failed`)
//   - chain-data API unreachable / error           -> `unverifiable` (keep UNKNOWN, never mark FAILED)

import { resolveTxHash } from "@meshsdk/core";
import { getTxStatus, type TxStatus, type TxStatusDeps, type TxStatusErrorReason } from "./tx-status.ts";
import type { TxSubmitterLike } from "./inspect-submit-tx.ts";

const HEX_32_BYTES_RE = /^[0-9a-f]{64}$/;

export interface ReconcileChainTxInput {
  /** Stored 64-char lowercase hex Cardano transaction ID from the interrupted execution. */
  readonly txHash: string;
  /** ISO-8601 upper bound of the transaction's validity window (`PreprodValidityWindow.validUntilIso`). */
  readonly validUntilIso: string;
  /**
   * Optional exact signed transaction CBOR hex from the original attempt.
   * Used ONLY if `deps.submitter` is also provided and status is `not_found` while the window is open.
   * Its hash is verified to equal `txHash` before submission so a different/rebuilt tx can never be submitted.
   */
  readonly signedTx?: string;
}

export interface ReconcileChainTxDeps {
  /** Injectable chain-status reader (defaults to `getTxStatus`). */
  readonly readTxStatus?: (txHash: string) => Promise<TxStatus>;
  /** Optional deps forwarded to default `getTxStatus` when `readTxStatus` is omitted. */
  readonly txStatusDeps?: TxStatusDeps;
  /** Optional chain submitter for safe identical resubmission while the validity window is open. */
  readonly submitter?: TxSubmitterLike;
  /** Optional clock override in Unix ms for deterministic testing (defaults to `Date.now`). */
  readonly nowMs?: () => number;
}

export type ReconcileTxOutcome =
  | {
      readonly status: "confirmed";
      readonly txHash: string;
      readonly confirmations: number;
      readonly blockHeight: number;
    }
  | {
      readonly status: "pending_on_chain";
      readonly txHash: string;
      readonly confirmations: number;
      readonly blockHeight: number;
    }
  | {
      readonly status: "resubmit_safe";
      readonly txHash: string;
      readonly resubmitted: boolean;
    }
  | {
      readonly status: "failed";
      readonly txHash: string;
      readonly reason: "validity_window_expired" | "contract_validation_failed";
    }
  | {
      readonly status: "unverifiable";
      readonly txHash: string;
      readonly reason: TxStatusErrorReason | "invalid_validity_window" | "resubmit_tx_hash_mismatch";
    };

/**
 * Reconciles an interrupted Cardano Preprod transaction by looking up its stored `txHash`.
 * Never builds a new transaction. When the transaction is `not_found` and the validity window
 * is still open, only the identical `signedTx` (hash-verified against `txHash`) may be resubmitted.
 */
export async function reconcileChainTx(
  input: ReconcileChainTxInput,
  deps: ReconcileChainTxDeps = {},
): Promise<ReconcileTxOutcome> {
  const txHash = typeof input.txHash === "string" ? input.txHash.trim() : "";
  if (!HEX_32_BYTES_RE.test(txHash)) {
    return { status: "unverifiable", txHash, reason: "invalid_tx_id" };
  }

  const validUntilMs = Date.parse(input.validUntilIso);
  if (!Number.isFinite(validUntilMs) || validUntilMs <= 0) {
    return { status: "unverifiable", txHash, reason: "invalid_validity_window" };
  }

  const readStatus =
    deps.readTxStatus ?? ((hash: string) => getTxStatus(hash, deps.txStatusDeps));

  let chainStatus: TxStatus;
  try {
    chainStatus = await readStatus(txHash);
  } catch {
    return { status: "unverifiable", txHash, reason: "api_unreachable" };
  }

  if (chainStatus.status === "confirmed") {
    return {
      status: "confirmed",
      txHash,
      confirmations: chainStatus.confirmations,
      blockHeight: chainStatus.blockHeight,
    };
  }

  if (chainStatus.status === "found") {
    return {
      status: "pending_on_chain",
      txHash,
      confirmations: chainStatus.confirmations,
      blockHeight: chainStatus.blockHeight,
    };
  }

  if (chainStatus.status === "error") {
    if (chainStatus.reason === "contract_validation_failed") {
      return { status: "failed", txHash, reason: "contract_validation_failed" };
    }
    // API down / unreachable / malformed response: must stay unverifiable (UNKNOWN), never FAILED.
    return { status: "unverifiable", txHash, reason: chainStatus.reason };
  }

  // chainStatus.status === "not_found"
  const nowMs = (deps.nowMs ?? Date.now)();
  if (nowMs >= validUntilMs) {
    // Validity window has closed and tx is not on-chain: it can never confirm.
    return { status: "failed", txHash, reason: "validity_window_expired" };
  }

  // Validity window is still open: identical resubmit is safe (no duplicate tx possible on Cardano).
  if (deps.submitter !== undefined && typeof input.signedTx === "string" && input.signedTx.trim().length > 0) {
    let candidateHash: string;
    try {
      candidateHash = resolveTxHash(input.signedTx.trim()).toLowerCase();
    } catch {
      return { status: "unverifiable", txHash, reason: "resubmit_tx_hash_mismatch" };
    }
    if (candidateHash !== txHash) {
      // Refuse to submit any transaction whose hash differs from the stored txHash.
      return { status: "unverifiable", txHash, reason: "resubmit_tx_hash_mismatch" };
    }
    try {
      await deps.submitter.submitTx(input.signedTx.trim());
    } catch {
      return { status: "unverifiable", txHash, reason: "api_unreachable" };
    }
    return { status: "resubmit_safe", txHash, resubmitted: true };
  }

  return { status: "resubmit_safe", txHash, resubmitted: false };
}
