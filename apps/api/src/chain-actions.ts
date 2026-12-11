// T1.3b, T2.4, T1.3c, Blueprint 6.2 (execute, retry and reconciliation), 6.7, 7; D4, D17, D18, D46, D47, D50.
// The chain side of POST /api/actions/execute for ESCROW_LOCK, ESCROW_RELEASE and ESCROW_REFUND.
//   - inspectForTransition: runs `inspectSignedTx` (T2.4) inside the execute transition, while the action is still
//     APPROVED, and computes the transaction id and the escrow output reference to store before anything is
//     submitted. A transaction that does not match the stored action is refused with TX_MISMATCH.
//   - createChainExecutors: the external call. It only submits the transaction that was inspected. It never builds one.
//   - reconcileAction and reconcileOpenActions (T1.3c): decide an EXECUTING or UNKNOWN action from the chain.
//     Confirmed means SUCCEEDED (Blueprint 6.2). A retry may resubmit the identical signed transaction, never another.
// Nothing here logs. Never log a signed transaction.
import { SLOT_CONFIG_NETWORK, cst, slotToBeginUnixTime } from "@meshsdk/core";
import { computeActionCommitment, inspectSignedTx, type InspectTxDataReader, type TxStatus } from "@seyvixa/chain";
import { createBudgetGuard } from "@seyvixa/budget";
import type { ReasonCode } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import type { ExecuteTransaction, Executors, Executor } from "./execute.ts";

export const CHAIN_ACTION_TYPES: readonly string[] = ["ESCROW_LOCK", "ESCROW_RELEASE", "ESCROW_REFUND"];
export const isChainAction = (actionType: string): boolean => CHAIN_ACTION_TYPES.includes(actionType);

// How long an unconfirmed transaction may stay unfound before reconciliation marks the action FAILED. A prototype
// setting. It is longer than MAX_TX_TTL_MS, and inspection refuses a transaction whose own validity ends later than
// that, so a transaction cannot still land after the window (Blueprint 6.2: FAILED only after the TTL has passed).
export const MAX_TX_TTL_MS = 60 * 60 * 1000;
export const RECONCILE_WINDOW_MS = 2 * 60 * 60 * 1000;
/**
 * Proposed D85 (superseding D72): explicit maximum transaction fee cap (5 tADA = 5,000,000 lovelace)
 * enforced by `inspectForTransition` so a tampered wallet fee cannot silently drain the buyer wallet.
 */
export const MAX_ESCROW_TX_FEE_LOVELACE = 5_000_000n;

// What execute needs from the chain. Production wraps the Mesh Blockfrost provider and `getTxStatus` (BB). Tests inject a fake.
export type ChainPort = {
  submitTx: (signedTx: string) => Promise<string>;
  getTxStatus: (txId: string) => Promise<TxStatus>;
};

const HEX_RE = /^(?:[0-9a-f]{2})+$/i;
const TX_ID_RE = /^[0-9a-f]{64}$/;

function decodeSignedTx(signedTx: string): cst.Transaction | null {
  const trimmed = signedTx.trim();
  if (!HEX_RE.test(trimmed)) return null;
  try {
    return cst.Transaction.fromCbor(cst.HexBlob(trimmed.toLowerCase()));
  } catch {
    return null;
  }
}

// The reader `inspectSignedTx` needs, over the transaction that holds the action's row lock. The lock record is
// returned only once the lock action SUCCEEDED, so a release or refund before that finds none and is refused (D46).
export function inspectionReader(tx: Queryable): InspectTxDataReader {
  return {
    async getActionById(actionId) {
      const result = await tx.query(
        `SELECT id, procurement_id, owner_id, action_type, status, canonical_payload, action_hash, commitment_salt
           FROM actions WHERE id = $1`,
        [actionId],
      );
      return result.rows[0] === undefined ? null : (result.rows[0] as never);
    },
    async getOwnerById(ownerId) {
      const result = await tx.query("SELECT id, owner_address, payment_key_hash FROM users WHERE id = $1", [ownerId]);
      return result.rows[0] === undefined ? null : (result.rows[0] as never);
    },
    async getLockTransactionByProcurementId(procurementId) {
      const result = await tx.query(
        `SELECT c.tx_hash, c.escrow_utxo_ref, c.status,
                EXISTS (SELECT 1 FROM actions s
                         WHERE s.procurement_id = $1
                           AND s.action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')
                           AND s.status IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')) AS settled
           FROM actions a
           JOIN chain_transactions c
             ON c.tx_hash = a.external_ref AND c.kind = 'ESCROW_LOCK' AND c.chain = 'cardano' AND c.network = 'preprod'
          WHERE a.procurement_id = $1 AND a.action_type = 'ESCROW_LOCK' AND a.status = 'SUCCEEDED'
          LIMIT 1`,
        [procurementId],
      );
      return result.rows[0] === undefined ? null : (result.rows[0] as never);
    },
  };
}

export type PreparedChainTx = { txHash: string; escrowRef: string | null; commitment: string };

// Called in the execute transition for a chain action, after the ticket, policy and approval checks and before the
// status changes. The stored action is the only truth; the caller's transaction is checked against it.
export async function inspectForTransition(
  tx: Queryable,
  action: { id: string; action_type: string; action_hash: string; canonical_payload: string; procurement_id: string },
  signedTx: string | undefined,
  now: Date,
  options?: { readonly maxFeeLovelace?: bigint },
): Promise<{ ok: true; prepared: PreparedChainTx } | { ok: false; code: ReasonCode }> {
  if (signedTx === undefined) return { ok: false, code: "TX_MISMATCH" };
  // Lock all chain actions for this procurement to prevent concurrent double-lock, double-refund,
  // or release-vs-refund races across independent connections.
  await tx.query(
    `SELECT id FROM actions
      WHERE procurement_id = $1
        AND action_type IN ('ESCROW_LOCK', 'ESCROW_RELEASE', 'ESCROW_REFUND')
      ORDER BY id ASC
      FOR UPDATE`,
    [action.procurement_id],
  );
  // Duplicate escrow guard: never allow a second ESCROW_LOCK for a procurement that already has one in flight or confirmed.
  if (action.action_type === "ESCROW_LOCK") {
    const dupLock = await tx.query(
      `SELECT 1 FROM actions
        WHERE procurement_id = $1
          AND action_type = 'ESCROW_LOCK'
          AND id <> $2
          AND status IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')
        LIMIT 1`,
      [action.procurement_id, action.id],
    );
    if (dupLock.rows.length > 0) {
      return { ok: false, code: "ACTION_NOT_EXECUTABLE" };
    }
  }
  // Mutual-exclusion guard for settlement actions: never allow double-refund, double-release,
  // or concurrent release-vs-refund for the same procurement.
  if (action.action_type === "ESCROW_RELEASE" || action.action_type === "ESCROW_REFUND") {
    const dupSettle = await tx.query(
      `SELECT 1 FROM actions
        WHERE procurement_id = $1
          AND action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')
          AND id <> $2
          AND status IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')
        LIMIT 1`,
      [action.procurement_id, action.id],
    );
    if (dupSettle.rows.length > 0) {
      return { ok: false, code: "TX_MISMATCH" };
    }
  }
  const reader = inspectionReader(tx);
  const inspected = await inspectSignedTx(signedTx, action.id, { db: reader });
  if (!inspected.ok) return { ok: false, code: "TX_MISMATCH" };

  // Proposed D85 (superseding D72): enforce explicit fee ceiling to prevent wallet fee-drain tampering.
  const decodedTx = decodeSignedTx(signedTx);
  const feeLovelace = decodedTx?.body().fee();
  const maxFee = options?.maxFeeLovelace ?? MAX_ESCROW_TX_FEE_LOVELACE;
  if (feeLovelace === undefined || feeLovelace <= 0n || feeLovelace > maxFee) {
    return { ok: false, code: "TX_MISMATCH" };
  }

  // DV4, Blueprint 6.2 and 6.7: refuse elapsed wallet transactions before consuming the approval.
  // The transaction must also expire soon, so "not found after the window" really means it is dead.
  const ttl = decodedTx?.body().ttl();
  if (ttl === undefined) return { ok: false, code: "TX_MISMATCH" };
  const expiresAt = slotToBeginUnixTime(Number(ttl), SLOT_CONFIG_NETWORK.preprod);
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime() || expiresAt > now.getTime() + MAX_TX_TTL_MS) {
    return { ok: false, code: "TX_MISMATCH" };
  }

  const salt = (await tx.query("SELECT commitment_salt FROM actions WHERE id = $1", [action.id])).rows[0]?.commitment_salt;
  if (typeof salt !== "string") return { ok: false, code: "TX_MISMATCH" };
  const commitment = computeActionCommitment(action.action_hash, salt);

  // The escrow output reference: for a lock, the new script output; for a settlement, the lock output it spends.
  let escrowRef: string | null = null;
  if (action.action_type === "ESCROW_LOCK") {
    const decoded = decodeSignedTx(signedTx);
    const payload = JSON.parse(action.canonical_payload) as { escrow_script_address: string };
    const outputs = decoded?.body().outputs() ?? [];
    const index = outputs.findIndex((out) => out.address().toBech32() === payload.escrow_script_address.trim());
    if (index < 0) return { ok: false, code: "TX_MISMATCH" };
    escrowRef = `${inspected.txHash}#${String(index)}`;
  } else {
    const lock = await reader.getLockTransactionByProcurementId(action.procurement_id);
    escrowRef = lock?.escrow_utxo_ref ?? null;
  }
  return { ok: true, prepared: { txHash: inspected.txHash, escrowRef, commitment } };
}

// Submits the inspected transaction. Submission is not confirmation: the result is PENDING and execute records the
// action as UNKNOWN until reconciliation sees it confirmed (Blueprint 6.2). A throw means the result is not known.
const submitInspected: (chain: ChainPort) => Executor = (chain) => async (call) => {
  if (call.signedTx === undefined || call.externalRef === undefined) {
    return { outcome: "FAILED", error: "TX_MISSING" };
  }
  const submitted = await chain.submitTx(call.signedTx);
  if (submitted.toLowerCase() !== call.externalRef) throw new Error("submitted transaction id differs from the inspected one");
  return { outcome: "PENDING", externalRef: call.externalRef };
};

export function createChainExecutors(chain: ChainPort): Executors {
  const executor = submitInspected(chain);
  return { ESCROW_LOCK: executor, ESCROW_RELEASE: executor, ESCROW_REFUND: executor };
}

export type SettlementSucceededHook = (input: {
  ownerId: string;
  procurementId: string;
  actionId: string;
  actionType: "ESCROW_RELEASE" | "ESCROW_REFUND";
}) => Promise<void>;

export type ReconcileDeps = {
  transaction: ExecuteTransaction;
  chain: ChainPort;
  windowMs?: number;
  /** Optional idempotent post-confirmation hook (e.g., auto-generating signed receipts on settlement SUCCEEDED). */
  onSettlementSucceeded?: SettlementSucceededHook;
};
export type ReconcileResult =
  | { ok: true; actionId: string; status: "SUCCEEDED" | "FAILED" | "UNKNOWN"; externalRef: string | null }
  | { ok: false; code: ReasonCode };

type Row = {
  id: string;
  owner_id: string;
  procurement_id: string;
  action_type: string;
  status: string;
  external_ref: string | null;
  reservation_id: string | null;
  updated_at: Date;
};

const CHAIN_STATUS = { SUCCEEDED: "CONFIRMED", FAILED: "FAILED", UNKNOWN: "SUBMITTED" } as const;

// Decides an EXECUTING or UNKNOWN chain action from the chain. `signedTx` is optional: a retry that resends the
// transaction lets reconciliation resubmit it while the window is open. It must be the stored transaction: its id
// must equal the stored external_ref, otherwise TX_MISMATCH and nothing happens. No second transaction is ever built.
export async function reconcileAction(
  deps: ReconcileDeps,
  input: { actionId: string; signedTx?: string },
  now: Date,
): Promise<ReconcileResult> {
  const { transaction, chain } = deps;
  const windowMs = deps.windowMs ?? RECONCILE_WINDOW_MS;

  let row: Row | undefined;
  try {
    row = (await transaction(async (tx) =>
      (
        await tx.query(
          `SELECT id, owner_id, procurement_id, action_type, status, external_ref, reservation_id, updated_at
             FROM actions WHERE id = $1`,
          [input.actionId],
        )
      ).rows[0],
    )) as Row | undefined;
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  if (row === undefined || !isChainAction(row.action_type) || (row.status !== "EXECUTING" && row.status !== "UNKNOWN")) {
    return { ok: false, code: "ACTION_NOT_EXECUTABLE" };
  }
  const txId = row.external_ref;
  if (txId === null || !TX_ID_RE.test(txId)) return { ok: false, code: "INTERNAL_ERROR" };

  if (input.signedTx !== undefined) {
    const decoded = decodeSignedTx(input.signedTx);
    if (decoded === null || String(decoded.getId()).toLowerCase() !== txId) return { ok: false, code: "TX_MISMATCH" };
  }

  // The chain call: no database transaction is open.
  let seen: TxStatus;
  try {
    seen = await chain.getTxStatus(txId);
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  if (seen.status === "error") {
    // contract_validation_failed means the chain executed the transaction and rejected it: it did not take effect.
    if (seen.reason !== "contract_validation_failed") return { ok: false, code: "INTERNAL_ERROR" };
  }

  let next: "SUCCEEDED" | "FAILED" | "UNKNOWN";
  let lastError: string | null = null;
  if (seen.status === "confirmed") {
    next = "SUCCEEDED";
  } else if (seen.status === "found") {
    next = "UNKNOWN";
    lastError = "AWAITING_CONFIRMATION";
  } else if (seen.status === "error") {
    next = "FAILED";
    lastError = "CHAIN_REJECTED";
  } else {
    // not_found: inside the window the identical transaction may be resubmitted; after it the action failed.
    if (now.getTime() - row.updated_at.getTime() >= windowMs) {
      next = "FAILED";
      lastError = "NOT_FOUND_AFTER_WINDOW";
    } else {
      next = "UNKNOWN";
      lastError = "AWAITING_CONFIRMATION";
      if (input.signedTx !== undefined) {
        try {
          await chain.submitTx(input.signedTx);
        } catch {
          // Still not known. The next reconciliation looks again.
        }
      }
    }
  }

  try {
    const outcome = await transaction(async (tx) => {
      const locked = await tx.query(
        "SELECT status FROM actions WHERE id = $1 AND status IN ('EXECUTING', 'UNKNOWN') FOR UPDATE",
        [row.id],
      );
      // Someone else already decided it. Report what is stored.
      if (locked.rows.length === 0) {
        const stored = await tx.query("SELECT status FROM actions WHERE id = $1", [row.id]);
        return stored.rows[0]?.status as "SUCCEEDED" | "FAILED" | "UNKNOWN";
      }
      // A terminal decision stamps updated_at. UNKNOWN keeps it, because the not-found window above counts from it.
      await tx.query(
        "UPDATE actions SET status = $2, last_error = $3, updated_at = CASE WHEN $2::text = 'UNKNOWN' THEN updated_at ELSE $4::timestamptz END WHERE id = $1",
        [row.id, next, lastError, now],
      );
      await tx.query("UPDATE chain_transactions SET status = $2 WHERE tx_hash = $1 AND chain = 'cardano' AND network = 'preprod'", [
        txId,
        CHAIN_STATUS[next],
      ]);
      if (next !== "UNKNOWN") {
        const guard = createBudgetGuard((fn) => fn(tx));
        if (next === "FAILED" && row.reservation_id !== null) {
          const released = await guard.release(row.reservation_id);
          if (!released.ok) throw new Error("reservation could not be released");
        }
        if (next === "SUCCEEDED") {
          if (row.reservation_id !== null) {
            const committed = await guard.commit(row.reservation_id);
            if (!committed.ok) throw new Error("reservation could not be committed");
          }
          // A confirmed lock commits the reservation of the purchase proposal it belongs to, if still held (D47: the lock
          // binds none). The proposal is the approved or executed PROPOSE_PURCHASE of the same procurement with the same
          // supplier and LKR total as the lock's payload. Other proposals keep their reservations.
          if (row.action_type === "ESCROW_LOCK") {
            const held = await tx.query(
              `SELECT b.id
                 FROM actions lock
                 JOIN actions a ON a.procurement_id = lock.procurement_id AND a.action_type = 'PROPOSE_PURCHASE'
                              AND a.status IN ('APPROVED', 'SUCCEEDED')
                              AND a.canonical_payload::jsonb ->> 'supplier_id' = lock.canonical_payload::jsonb ->> 'supplier_id'
                              AND a.canonical_payload::jsonb ->> 'total_lkr' = lock.canonical_payload::jsonb ->> 'total_lkr'
                 JOIN budget_reservations b ON b.id = a.reservation_id AND b.status = 'RESERVED'
                WHERE lock.id = $1 FOR UPDATE OF b`,
              [row.id],
            );
            for (const reservation of held.rows) {
              const committed = await guard.commit(reservation.id as string);
              if (!committed.ok) throw new Error("reservation could not be committed");
            }
          }
        }
        await tx.query(
          `INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id, action_id)
           VALUES (NULL, 'EXECUTE_OUTCOME', $1, $1, $2, $3, $4)`,
          [next, `actions/${row.id}`, row.procurement_id, row.id],
        );
      }
      return next;
    });
    if (
      outcome === "SUCCEEDED" &&
      (row.action_type === "ESCROW_RELEASE" || row.action_type === "ESCROW_REFUND") &&
      deps.onSettlementSucceeded !== undefined
    ) {
      try {
        await deps.onSettlementSucceeded({
          ownerId: row.owner_id,
          procurementId: row.procurement_id,
          actionId: row.id,
          actionType: row.action_type,
        });
      } catch {
        // Never fail or roll back a confirmed on-chain settlement if optional receipt generation fails.
      }
    }
    return { ok: true, actionId: row.id, status: outcome, externalRef: txId };
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
}

// Run at start-up (wired in BB): decides every EXECUTING or UNKNOWN chain action that has a stored transaction id.
// No signed transaction is available here, so nothing is resubmitted; the owner's retry does that.
export async function reconcileOpenActions(deps: ReconcileDeps, now: Date): Promise<{ checked: number; decided: number }> {
  const open = await deps.transaction(async (tx) =>
    (
      await tx.query(
        `SELECT id FROM actions
          WHERE action_type IN ('ESCROW_LOCK', 'ESCROW_RELEASE', 'ESCROW_REFUND')
            AND status IN ('EXECUTING', 'UNKNOWN') AND external_ref IS NOT NULL
          ORDER BY updated_at, id`,
      )
    ).rows,
  );
  let decided = 0;
  for (const { id } of open) {
    const result = await reconcileAction(deps, { actionId: id as string }, now);
    if (result.ok && result.status !== "UNKNOWN") decided += 1;
  }
  return { checked: open.length, decided };
}
