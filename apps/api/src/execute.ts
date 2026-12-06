// T1.3a, Blueprint 6.2 ("Revalidation at execution", "Closing the time-of-check/time-of-use gap"); D2, D16, D17, D43,
// D50, D52. POST /api/actions/execute: the three phases.
//   1. Transition (one database transaction, row locks): repeat every check from current state, then move the
//      action from APPROVED to EXECUTING, which consumes the ticket (D50), and mark the approval used.
//   2. External call, outside any database transaction, through an injected executor. T1.3a wires no real
//      connector or chain call: escrow types have no executor yet and are refused before anything changes.
//   3. Outcome (second transaction): SUCCEEDED (a bound reservation becomes COMMITTED), FAILED (it becomes
//      RELEASED) or UNKNOWN (it stays held).
// Chain actions (T1.3b, T2.4): the signed transaction is inspected in phase 1 and its id is stored before submission.
// Submission is not confirmation, so the outcome is UNKNOWN until reconciliation sees it confirmed (T1.3c). A retry of an
// EXECUTING or UNKNOWN chain action by its owner runs reconciliation instead of the ticket check, which the first run consumed.
// The caller sends only the action id and the ticket. The stored payload is the only thing that is ever executed.
// Nothing here logs. Never log a ticket.
import { createBudgetGuard } from "@seyvixa/budget";
import { sha256Hex, type ActionType, type ReasonCode } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { isChainAction, inspectForTransition, reconcileAction, type ChainPort, type PreparedChainTx, type SettlementSucceededHook } from "./chain-actions.ts";
import { READ_ACTION_TYPES } from "./actions.ts";
import { loadValidGrant } from "./grants.ts";
import { POLICY_VERSION, checkPolicy, toCents, type PolicyCaller } from "./policy.ts";
import { validateTicket } from "./tickets.ts";
import { verifyStoredQuoteReadOnly } from "./quote-shield.ts";

// Runs one database transaction. Production gives it a pooled BEGIN/COMMIT; tests use savepointTransaction.
export type ExecuteTransaction = <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;

// Runs inside an outer transaction on one client (the test harness) by using a savepoint.
export function savepointTransaction(db: Queryable): ExecuteTransaction {
  let counter = 0;
  return async (fn) => {
    const name = `exec_sp_${++counter}`;
    await db.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(db);
      await db.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await db.query(`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
}

export type ExecutableAction = {
  id: string;
  action_type: string;
  owner_id: string;
  procurement_id: string;
  action_hash: string;
  canonical_payload: string;
  reservation_id: string | null;
};

// What an executor returns. FAILED means it is certain nothing took effect. Throwing means the result is not
// known (timeout, crash, lost response): the action becomes UNKNOWN and its reservation stays held.
// PENDING: submitted, not confirmed. The action becomes UNKNOWN with its reservation held until reconciliation decides.
export type ExecutorResult =
  | { outcome: "SUCCEEDED"; externalRef?: string; data?: unknown } // data: a read action's result, returned and never stored
  | { outcome: "FAILED"; error: string }
  | { outcome: "PENDING"; externalRef: string };
export type Executor = (call: {
  action: ExecutableAction;
  idempotencyKey: string;
  signedTx?: string;
  externalRef?: string;
}) => Promise<ExecutorResult>;
export type Executors = Partial<Record<string, Executor>>;

// PROPOSE_PURCHASE has no external effect (decision for T1.3): executing it records that the approved proposal
// was accepted. Escrow actions get their executors in T1.3b.
export const DEFAULT_EXECUTORS: Executors = {
  PROPOSE_PURCHASE: async () => ({ outcome: "SUCCEEDED" }),
};

export type ExecuteResult =
  | { ok: true; actionId: string; status: "SUCCEEDED" | "FAILED" | "UNKNOWN"; externalRef: string | null; data?: unknown }
  | { ok: false; code: ReasonCode };

type Denied = { denied: ReasonCode };

export async function executeAction(
  deps: {
    transaction: ExecuteTransaction;
    integrityKey: string;
    executors: Executors;
    chain?: ChainPort;
    onSettlementSucceeded?: SettlementSucceededHook;
  },
  input: { caller: PolicyCaller; actionId: string; ticket: string; signedTx?: string },
  now: Date,
): Promise<ExecuteResult> {
  const { transaction, integrityKey, executors } = deps;
  const { caller, actionId } = input;

  // Retry (T1.3c): the owner of an EXECUTING or UNKNOWN chain action asks again. The ticket was consumed by the first
  // run, so this runs reconciliation. It never builds or accepts a different transaction.
  if (deps.chain !== undefined && caller.kind === "owner") {
    try {
      const peek = await transaction(async (tx) =>
        (await tx.query("SELECT owner_id, action_type, status FROM actions WHERE id = $1", [actionId])).rows[0],
      );
      if (
        peek !== undefined &&
        peek.owner_id === caller.ownerId &&
        isChainAction(peek.action_type as string) &&
        (peek.status === "EXECUTING" || peek.status === "UNKNOWN")
      ) {
        return await reconcileAction(
          { transaction, chain: deps.chain, onSettlementSucceeded: deps.onSettlementSucceeded },
          { actionId, signedTx: input.signedTx },
          now,
        );
      }
    } catch {
      return { ok: false, code: "INTERNAL_ERROR" };
    }
  }

  // Phase 1: transition.
  type Started = { action: ExecutableAction; idempotencyKey: string; chainTx: PreparedChainTx | null };
  let started: Started | Denied;
  try {
    started = await transaction(async (tx): Promise<Started | Denied> => {
      // Lock the action first. Everything below reads state that cannot change under us.
      const locked = await tx.query(
        `SELECT id, owner_id, procurement_id, action_type, action_hash, canonical_payload, policy_version,
                reservation_id, status, quote_id, quote_revision, quote_hash
           FROM actions WHERE id = $1 FOR UPDATE`,
        [actionId],
      );
      const row = locked.rows[0];
      // An unknown action, another owner's action and a bad ticket all look the same.
      if (row === undefined) return { denied: "TICKET_INVALID" };
      if (caller.kind === "owner" && row.owner_id !== caller.ownerId) return { denied: "TICKET_INVALID" };
      // Release and refund (D17): the owner's signature on the exact transaction is the approval, checked below, so
      // they have no ticket. Only the owner session may run one, and only from PENDING_APPROVAL.
      const isSettlement =
        (row.action_type === "ESCROW_RELEASE" || row.action_type === "ESCROW_REFUND") &&
        row.status === "PENDING_APPROVAL" &&
        caller.kind === "owner";
      if (!isSettlement) {
        const ticket = await validateTicket(tx, { ticket: input.ticket, actionId, caller }, now);
        if (!ticket.ok) return { denied: ticket.code };
      }

      const action: ExecutableAction = {
        id: row.id as string,
        action_type: row.action_type as string,
        owner_id: row.owner_id as string,
        procurement_id: row.procurement_id as string,
        action_hash: row.action_hash as string,
        canonical_payload: row.canonical_payload as string,
        reservation_id: (row.reservation_id as string | null) ?? null,
      };

      // Policy version (D16), then the stored payload still hashes to the stored action hash (D43).
      if (row.policy_version !== POLICY_VERSION) return { denied: "POLICY_VERSION_STALE" };
      if (sha256Hex(action.canonical_payload) !== action.action_hash) return { denied: "PAYLOAD_HASH_MISMATCH" };
      let payload: { total_lkr?: unknown; nonce?: unknown; resource?: unknown };
      try {
        payload = JSON.parse(action.canonical_payload) as typeof payload;
      } catch {
        return { denied: "PAYLOAD_HASH_MISMATCH" };
      }

      // No executor, no execution: nothing changes.
      if (executors[action.action_type] === undefined) return { denied: "ACTION_NOT_EXECUTABLE" };

      // Items 1 to 4 for an agent (Blueprint 6.2): the same policy check as evaluate, from current state. The
      // resource is the one stored with the action's evaluation event. The grant must belong to the action's owner.
      if (caller.kind === "agent") {
        const evaluated = await tx.query(
          "SELECT resource FROM policy_events WHERE action_id = $1 AND agent_id = $2 AND action = $3 ORDER BY created_at, id LIMIT 1",
          [actionId, caller.agentId, action.action_type],
        );
        const resource = evaluated.rows[0]?.resource;
        if (typeof resource !== "string") return { denied: "OWNER_MISMATCH" };
        // A read action stores its resource. It must have one, and it must still be the one that was evaluated.
        const isRead = (READ_ACTION_TYPES as readonly string[]).includes(action.action_type);
        if (isRead && typeof payload.resource !== "string") return { denied: "PAYLOAD_HASH_MISMATCH" };
        if (payload.resource !== undefined && payload.resource !== resource) return { denied: "PAYLOAD_HASH_MISMATCH" };
        const grant = await tx.query("SELECT 1 FROM agent_grants WHERE agent_id = $1 AND owner_id = $2 FOR UPDATE", [
          caller.agentId,
          action.owner_id,
        ]);
        if (grant.rows.length === 0) return { denied: "OWNER_MISMATCH" };
        const policy = await checkPolicy(
          tx,
          {
            caller,
            tool: action.action_type as ActionType,
            resource,
            parameters: { total_lkr: payload.total_lkr },
          },
          integrityKey,
          now,
        );
        if (policy.decision !== "ALLOW") return { denied: policy.decision === "DENY" ? policy.reasonCode : "INTERNAL_ERROR" };
        // The grant the policy check enforced (the live one with the latest expiry) must belong to the action's owner.
        // The query above only proves that some grant of this owner exists, even a revoked one.
        const enforced = await loadValidGrant(tx, caller.agentId, integrityKey, now);
        if (!enforced.ok || enforced.grant.owner_id !== action.owner_id) return { denied: "OWNER_MISMATCH" };
      }

      // Item 5: where the purchase needs approval (ESCROW_LOCK), the approval must exist for this exact action,
      // be unexpired and unused. It is bound to the action below.
      let approvalId: string | null = null;
      if (action.action_type === "ESCROW_LOCK") {
        const approval = await tx.query(
          `SELECT id, used_at, expires_at FROM approvals
            WHERE action_hash = $1 AND nonce = $2 AND approver_id = $3 FOR UPDATE`,
          [action.action_hash, payload.nonce, action.owner_id],
        );
        const found = approval.rows[0];
        if (found === undefined) return { denied: "APPROVAL_INVALID" };
        if (found.used_at !== null) return { denied: "APPROVAL_USED" };
        if (now.getTime() >= (found.expires_at as Date).getTime()) return { denied: "APPROVAL_EXPIRED" };
        approvalId = found.id as string;
      }

      // Item 5b (QuoteShield AI, AQT4/AQT5): re-verify quotation authenticity, key revocation, expiry, and
      // (quote_id, quote_revision, quote_hash) binding at execution time (closes TOCTOU gap between evaluate and execute).
      if (
        (action.action_type === "PROPOSE_PURCHASE" || action.action_type === "ESCROW_LOCK") &&
        typeof row.quote_id === "string"
      ) {
        const qs = await verifyStoredQuoteReadOnly(tx, {
          quoteId: row.quote_id,
          procurementId: action.procurement_id,
          expectedRevision: typeof row.quote_revision === "number" ? row.quote_revision : undefined,
          expectedQuoteHash: typeof row.quote_hash === "string" ? row.quote_hash : undefined,
          now,
        });
        if (qs === null) return { denied: "PAYLOAD_HASH_MISMATCH" };
        if (qs.hasSignedRevision || qs.supplierHasEnrolledKey) {
          if (typeof row.quote_revision !== "number" || typeof row.quote_hash !== "string" || !qs.bindingOk) {
            return { denied: "PAYLOAD_HASH_MISMATCH" };
          }
          if (qs.result.status !== "VERIFIED") return { denied: "ACTION_NOT_EXECUTABLE" };
        }
      }

      // Item 6: an active reservation for this action and amount. A purchase proposal must have one. An owner's
      // escrow action binds none (D47), so it is checked only if one is bound.
      if (action.reservation_id === null) {
        if (action.action_type === "PROPOSE_PURCHASE") return { denied: "RESERVATION_MISSING" };
      } else {
        const reservation = await tx.query(
          "SELECT status, procurement_id, amount::text AS amount FROM budget_reservations WHERE id = $1 FOR UPDATE",
          [action.reservation_id],
        );
        const held = reservation.rows[0];
        const total = payload.total_lkr;
        if (
          held === undefined ||
          held.status !== "RESERVED" ||
          held.procurement_id !== action.procurement_id ||
          typeof total !== "string" ||
          toCents(held.amount as string) !== toCents(total)
        ) {
          return { denied: "RESERVATION_MISSING" };
        }
      }

      // Chain actions (T2.4): the owner signed transaction must match the stored action exactly. The action is
      // still APPROVED here, so a mismatch changes nothing and the ticket stays usable.
      let chainTx: PreparedChainTx | null = null;
      if (isChainAction(action.action_type)) {
        // Inspection expects an APPROVED action. For a settlement this is the same transaction, so a mismatch rolls
        // it back to PENDING_APPROVAL.
        if (isSettlement) {
          // One settlement per lock, also under concurrency: release and refund are separate rows, so both lock the
          // lock action's row and the second one sees the first one's status when it inspects.
          await tx.query("SELECT 1 FROM actions WHERE procurement_id = $1 AND action_type = 'ESCROW_LOCK' FOR UPDATE", [
            action.procurement_id,
          ]);
          const approved = await tx.query(
            "UPDATE actions SET status = 'APPROVED' WHERE id = $1 AND status = 'PENDING_APPROVAL' RETURNING id",
            [action.id],
          );
          if (approved.rows.length !== 1) throw new Error("settlement was not PENDING_APPROVAL");
        }
        const inspected = await inspectForTransition(tx, action, input.signedTx, now);
        if (!inspected.ok) {
          if (isSettlement) await tx.query("UPDATE actions SET status = 'PENDING_APPROVAL' WHERE id = $1", [action.id]);
          return { denied: inspected.code };
        }
        chainTx = inspected.prepared;
      }

      // The transition. The ticket is consumed by leaving APPROVED (D50). A retry of the same action later uses
      // the same idempotency key.
      const idempotencyKey = `exec-${action.id}`;
      if (approvalId !== null) {
        const used = await tx.query("UPDATE approvals SET used_at = $2 WHERE id = $1 AND used_at IS NULL RETURNING id", [approvalId, now]);
        if (used.rows.length !== 1) throw new Error("approval was used concurrently");
      }
      const moved = await tx.query(
        "UPDATE actions SET status = 'EXECUTING', idempotency_key = $2, updated_at = $3, external_ref = $4 WHERE id = $1 AND status = 'APPROVED' RETURNING id",
        [action.id, idempotencyKey, now, chainTx?.txHash ?? null],
      );
      if (moved.rows.length !== 1) throw new Error("action was not APPROVED");
      if (chainTx !== null) {
        // Written before submission, so a crash after this point leaves a trace to reconcile from (Blueprint 6.2).
        const written = await tx.query(
          `INSERT INTO chain_transactions (chain, network, kind, tx_hash, escrow_utxo_ref, action_commitment, status)
           VALUES ('cardano', 'preprod', $1, $2, $3, $4, 'SUBMITTING') ON CONFLICT DO NOTHING RETURNING id`,
          [action.action_type, chainTx.txHash, chainTx.escrowRef, chainTx.commitment],
        );
        // A throw, not a return: the whole transition (status, approval, settlement flip) must roll back.
        if (written.rows.length !== 1) throw new Error("transaction id is already recorded");
      }
      await tx.query(
        `INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id, action_id)
         VALUES ($1, 'EXECUTE_START', 'ALLOW', 'ALLOW', $2, $3, $4)`,
        [caller.kind === "agent" ? caller.agentId : null, `actions/${action.id}`, action.procurement_id, action.id],
      );
      return { action, idempotencyKey, chainTx };
    });
  } catch {
    // Fail closed. The transaction was rolled back, so the action is unchanged.
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  if ("denied" in started) return { ok: false, code: started.denied };
  const { action, idempotencyKey, chainTx } = started;

  // Phase 2: the external call. No database transaction is open and no lock is held.
  let result: ExecutorResult | null;
  try {
    result = await executors[action.action_type]!({ action, idempotencyKey, signedTx: input.signedTx, externalRef: chainTx?.txHash });
  } catch {
    result = null;
  }
  const status = result === null || result.outcome === "PENDING" ? "UNKNOWN" : result.outcome;
  const externalRef = result !== null && result.outcome === "SUCCEEDED" ? (result.externalRef ?? null) : null;
  // A fixed code, never the executor's own message (it could carry a secret or supplier text).
  const lastError =
    result === null
      ? "EXECUTOR_RESULT_UNKNOWN"
      : result.outcome === "PENDING"
        ? "AWAITING_CONFIRMATION"
        : result.outcome === "FAILED"
          ? result.error.slice(0, 200)
          : null;

  // Phase 3: the outcome. If this transaction cannot commit, the action stays EXECUTING for reconciliation (T1.3c).
  let finalStatus: "SUCCEEDED" | "FAILED" | "UNKNOWN";
  try {
    finalStatus = await transaction(async (tx): Promise<"SUCCEEDED" | "FAILED" | "UNKNOWN"> => {
      const updated = await tx.query(
        "UPDATE actions SET status = $2, external_ref = COALESCE($3, external_ref), last_error = $4, updated_at = $5 WHERE id = $1 AND status = 'EXECUTING' RETURNING id",
        [action.id, status, externalRef, lastError, now],
      );
      if (updated.rows.length !== 1) {
        // A reconciliation (the owner's retry) decided this action while the call was in flight. It moved the
        // reservation and wrote the audit row, so there is nothing left to do here; report what is stored.
        const stored = await tx.query("SELECT status FROM actions WHERE id = $1", [action.id]);
        const current = stored.rows[0]?.status;
        if (chainTx === null || (current !== "SUCCEEDED" && current !== "FAILED" && current !== "UNKNOWN")) {
          throw new Error("action was not EXECUTING");
        }
        return current;
      }
      if (chainTx !== null) {
        const chainStatus = status === "FAILED" ? "FAILED" : status === "SUCCEEDED" ? "CONFIRMED" : "SUBMITTED";
        await tx.query("UPDATE chain_transactions SET status = $2 WHERE tx_hash = $1 AND chain = 'cardano' AND network = 'preprod'", [
          chainTx.txHash,
          chainStatus,
        ]);
      }
      // The reservation moves in the same transaction as the status. UNKNOWN keeps it held.
      if (action.reservation_id !== null && status !== "UNKNOWN") {
        const guard = createBudgetGuard((fn) => fn(tx));
        const moved = status === "SUCCEEDED" ? await guard.commit(action.reservation_id) : await guard.release(action.reservation_id);
        if (!moved.ok) throw new Error("reservation could not move");
      }
      await tx.query(
        `INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id, action_id)
         VALUES ($1, 'EXECUTE_OUTCOME', $2, $2, $3, $4, $5)`,
        [caller.kind === "agent" ? caller.agentId : null, status, `actions/${action.id}`, action.procurement_id, action.id],
      );
      return status;
    });
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  const data = result !== null && result.outcome === "SUCCEEDED" && finalStatus === "SUCCEEDED" ? result.data : undefined;
  return { ok: true, actionId: action.id, status: finalStatus, externalRef: externalRef ?? chainTx?.txHash ?? null, data };
}
