// T1.3a, Blueprint 6.2 ("Revalidation at execution", "Closing the time-of-check/time-of-use gap"); D2, D16, D17, D43,
// D50, D52. POST /api/actions/execute: the three phases.
//   1. Transition (one database transaction, row locks): repeat every check from current state, then move the
//      action from APPROVED to EXECUTING, which consumes the ticket (D50), and mark the approval used.
//   2. External call, outside any database transaction, through an injected executor. T1.3a wires no real
//      connector or chain call: escrow types have no executor yet and are refused before anything changes.
//   3. Outcome (second transaction): SUCCEEDED (a bound reservation becomes COMMITTED), FAILED (it becomes
//      RELEASED) or UNKNOWN (it stays held).
// Reconciliation of EXECUTING and UNKNOWN actions is T1.3c. Until then such an action is not executable again.
// The caller sends only the action id and the ticket. The stored payload is the only thing that is ever executed.
// Nothing here logs. Never log a ticket.
import { createBudgetGuard } from "@seyvixa/budget";
import { sha256Hex, type ReasonCode } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { POLICY_VERSION, checkPolicy, toCents, type PolicyCaller } from "./policy.ts";
import { validateTicket } from "./tickets.ts";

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
export type ExecutorResult = { outcome: "SUCCEEDED"; externalRef?: string } | { outcome: "FAILED"; error: string };
export type Executor = (call: { action: ExecutableAction; idempotencyKey: string; signedTx?: string }) => Promise<ExecutorResult>;
export type Executors = Partial<Record<string, Executor>>;

// PROPOSE_PURCHASE has no external effect (decision for T1.3): executing it records that the approved proposal
// was accepted. Escrow actions get their executors in T1.3b.
export const DEFAULT_EXECUTORS: Executors = {
  PROPOSE_PURCHASE: async () => ({ outcome: "SUCCEEDED" }),
};

export type ExecuteResult =
  | { ok: true; actionId: string; status: "SUCCEEDED" | "FAILED" | "UNKNOWN"; externalRef: string | null }
  | { ok: false; code: ReasonCode };

type Denied = { denied: ReasonCode };

export async function executeAction(
  deps: { transaction: ExecuteTransaction; integrityKey: string; executors: Executors },
  input: { caller: PolicyCaller; actionId: string; ticket: string; signedTx?: string },
  now: Date,
): Promise<ExecuteResult> {
  const { transaction, integrityKey, executors } = deps;
  const { caller, actionId } = input;

  // Phase 1: transition.
  let started: { action: ExecutableAction; idempotencyKey: string } | Denied;
  try {
    started = await transaction(async (tx): Promise<{ action: ExecutableAction; idempotencyKey: string } | Denied> => {
      // Lock the action first. Everything below reads state that cannot change under us.
      const locked = await tx.query(
        `SELECT id, owner_id, procurement_id, action_type, action_hash, canonical_payload, policy_version,
                reservation_id, status
           FROM actions WHERE id = $1 FOR UPDATE`,
        [actionId],
      );
      const row = locked.rows[0];
      // An unknown action, another owner's action and a bad ticket all look the same.
      if (row === undefined) return { denied: "TICKET_INVALID" };
      if (caller.kind === "owner" && row.owner_id !== caller.ownerId) return { denied: "TICKET_INVALID" };
      const ticket = await validateTicket(tx, { ticket: input.ticket, actionId, caller }, now);
      if (!ticket.ok) return { denied: ticket.code };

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
      let payload: { total_lkr?: unknown; nonce?: unknown };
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
        const grant = await tx.query("SELECT 1 FROM agent_grants WHERE agent_id = $1 AND owner_id = $2 FOR UPDATE", [
          caller.agentId,
          action.owner_id,
        ]);
        if (grant.rows.length === 0) return { denied: "OWNER_MISMATCH" };
        const policy = await checkPolicy(
          tx,
          {
            caller,
            tool: action.action_type as "PROPOSE_PURCHASE",
            resource,
            parameters: { total_lkr: payload.total_lkr },
          },
          integrityKey,
          now,
        );
        if (policy.decision !== "ALLOW") return { denied: policy.decision === "DENY" ? policy.reasonCode : "INTERNAL_ERROR" };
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

      // The transition. The ticket is consumed by leaving APPROVED (D50). A retry of the same action later uses
      // the same idempotency key.
      const idempotencyKey = `exec-${action.id}`;
      if (approvalId !== null) {
        const used = await tx.query("UPDATE approvals SET used_at = $2 WHERE id = $1 AND used_at IS NULL RETURNING id", [approvalId, now]);
        if (used.rows.length !== 1) throw new Error("approval was used concurrently");
      }
      const moved = await tx.query(
        "UPDATE actions SET status = 'EXECUTING', idempotency_key = $2, updated_at = $3 WHERE id = $1 AND status = 'APPROVED' RETURNING id",
        [action.id, idempotencyKey, now],
      );
      if (moved.rows.length !== 1) throw new Error("action was not APPROVED");
      await tx.query(
        `INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id, action_id)
         VALUES ($1, 'EXECUTE_START', 'ALLOW', 'ALLOW', $2, $3, $4)`,
        [caller.kind === "agent" ? caller.agentId : null, `actions/${action.id}`, action.procurement_id, action.id],
      );
      return { action, idempotencyKey };
    });
  } catch {
    // Fail closed. The transaction was rolled back, so the action is unchanged.
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  if ("denied" in started) return { ok: false, code: started.denied };
  const { action, idempotencyKey } = started;

  // Phase 2: the external call. No database transaction is open and no lock is held.
  let result: ExecutorResult | null;
  try {
    result = await executors[action.action_type]!({ action, idempotencyKey, signedTx: input.signedTx });
  } catch {
    result = null;
  }
  const status = result === null ? "UNKNOWN" : result.outcome;
  const externalRef = result !== null && result.outcome === "SUCCEEDED" ? (result.externalRef ?? null) : null;
  // A fixed code, never the executor's own message (it could carry a secret or supplier text).
  const lastError = result === null ? "EXECUTOR_RESULT_UNKNOWN" : result.outcome === "FAILED" ? result.error.slice(0, 200) : null;

  // Phase 3: the outcome. If this transaction cannot commit, the action stays EXECUTING for reconciliation (T1.3c).
  try {
    await transaction(async (tx) => {
      const updated = await tx.query(
        "UPDATE actions SET status = $2, external_ref = $3, last_error = $4, updated_at = $5 WHERE id = $1 AND status = 'EXECUTING' RETURNING id",
        [action.id, status, externalRef, lastError, now],
      );
      if (updated.rows.length !== 1) throw new Error("action was not EXECUTING");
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
    });
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  return { ok: true, actionId: action.id, status, externalRef };
}
