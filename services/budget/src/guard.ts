// T4.1a, Blueprint 6.4 (Budget Guard) and 9 item 8, decisions D2b, D4, D26: atomic, idempotent budget
// reservations in PostgreSQL. The budget is shared across agents, so every reserve for one procurement is
// serialised by a row lock on that procurement (SELECT ... FOR UPDATE) inside one transaction. This is not a
// frontend check and not a plain read-then-insert: two concurrent reserves cannot both pass the balance check.
//
// This file takes the database as an argument and never imports pg, so any caller (the gateway route, tests)
// can run it on its own transaction. default.ts wires the default pool for the guide's plain functions.
//
// The guard does not decide who may reserve. The caller (POST /api/budget/reservations, T4.1b) authenticates
// the agent and runs the policy check first. The guard only protects the budget. Nothing here logs.
import { idSchema, positiveLkrAmountSchema } from "@seyvixa/shared";

export type TxClient = { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };
// Runs fn inside one database transaction: BEGIN, fn, COMMIT, or ROLLBACK if fn throws.
export type Transaction = <T>(fn: (client: TxClient) => Promise<T>) => Promise<T>;

export type ReservationStatus = "RESERVED" | "COMMITTED" | "RELEASED";
export type Reservation = {
  id: string;
  procurementId: string;
  agentId: string;
  amountLkr: string; // exact decimal text from numeric(14,2), for example "70000.00"
  status: ReservationStatus;
};

// Over budget is a result, not an exception. BUDGET_EXCEEDED and RESERVATION_MISSING are decision D4 reason codes.
// A denial caused by an owner-configured limit (1C) carries `limit`, so callers can label it OWNER_CONFIGURED. The reason
// code stays BUDGET_EXCEEDED (no new code). A procurement-budget denial has no `limit` field.
export type OwnerLimitKind = "MONTHLY" | "PER_TRANSACTION";
export type OwnerLimitDenial = { source: "OWNER_CONFIGURED"; kind: OwnerLimitKind };
export type ReserveResult =
  | { ok: true; reservation: Reservation; repeated: boolean }
  | { ok: false; code: "BUDGET_EXCEEDED"; limit?: OwnerLimitDenial };
export type TransitionResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; code: "RESERVATION_MISSING" }
  // F9: an action bound to this reservation is EXECUTING or UNKNOWN, so it may not be released from outside that action.
  | { ok: false; code: "RESERVATION_IN_USE" };

// Programming or data errors the caller must not see as a normal answer: malformed input, an unknown
// procurement, or an idempotency key reused for a different request. D4 has no code for these, so none is invented.
export class BudgetGuardError extends Error {}

// 1C: owner-level limits in integer minor units (cents). Set by environment only (no endpoint, Blueprint Section 7 unchanged).
export type OwnerLimits = { monthlyMinor?: bigint; perTxMinor?: bigint };
export type OwnerLimitOptions = { ownerLimits?: OwnerLimits | undefined; now?: () => Date };

const LKR_DECIMAL = /^(\d+)(?:\.(\d{1,2}))?$/;
function parseLimit(name: string, raw: string | undefined): bigint | undefined {
  const text = (raw ?? "").trim();
  if (text === "") return undefined;
  const match = LKR_DECIMAL.exec(text);
  if (match === null) throw new BudgetGuardError(`${name} must be a positive decimal LKR amount with at most 2 decimals`);
  const minor = BigInt(match[1]!) * 100n + BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  if (minor <= 0n) throw new BudgetGuardError(`${name} must be greater than zero`);
  return minor;
}
// Reads OWNER_MONTHLY_LIMIT_LKR and OWNER_PER_TX_LIMIT_LKR. Unset or empty means no limit. Anything malformed, zero,
// negative or over-precise throws, so the process refuses to start rather than run unlimited by mistake.
export function parseOwnerLimitsFromEnv(env: Record<string, string | undefined>): OwnerLimits | undefined {
  const monthlyMinor = parseLimit("OWNER_MONTHLY_LIMIT_LKR", env.OWNER_MONTHLY_LIMIT_LKR);
  const perTxMinor = parseLimit("OWNER_PER_TX_LIMIT_LKR", env.OWNER_PER_TX_LIMIT_LKR);
  if (monthlyMinor !== undefined && perTxMinor !== undefined && perTxMinor > monthlyMinor) {
    throw new BudgetGuardError("OWNER_PER_TX_LIMIT_LKR must not exceed OWNER_MONTHLY_LIMIT_LKR");
  }
  if (monthlyMinor === undefined && perTxMinor === undefined) return undefined;
  return { ...(monthlyMinor !== undefined ? { monthlyMinor } : {}), ...(perTxMinor !== undefined ? { perTxMinor } : {}) };
}
const toMinor = (amount: string): bigint => {
  const [whole = "0", frac = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0") || "0");
};
const minorToDecimal = (minor: bigint): string => `${minor / 100n}.${String(minor % 100n).padStart(2, "0")}`;

const COLUMNS = "id, procurement_id, agent_id, amount::text AS amount, status";
const toReservation = (row: Record<string, unknown>): Reservation => ({
  id: row.id as string,
  procurementId: row.procurement_id as string,
  agentId: row.agent_id as string,
  amountLkr: row.amount as string,
  status: row.status as ReservationStatus,
});

const requireId = (value: unknown, name: string): string => {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) throw new BudgetGuardError(`${name} must be a valid id`);
  return parsed.data.toLowerCase();
};

export type BudgetGuard = {
  reserve(procurementId: string, agentId: string, amountLkr: string, idempotencyKey: string): Promise<ReserveResult>;
  commit(reservationId: string): Promise<TransitionResult>;
  release(reservationId: string): Promise<TransitionResult>;
};

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";

export function createBudgetGuard(transaction: Transaction, options: OwnerLimitOptions = {}): BudgetGuard {
  const ownerLimits = options.ownerLimits;
  const clock = options.now ?? (() => new Date());
  async function reserveOnce(procurementId: string, agentId: string, amount: string, key: string): Promise<ReserveResult> {
    return transaction(async (db) => {
      // The lock. A second reserve for this procurement waits here until the first one commits or rolls back,
      // then sees its row in the sum below.
      const procurement = await db.query("SELECT budget::text AS budget, owner_id FROM procurements WHERE id = $1 FOR UPDATE", [procurementId]);
      if (procurement.rows.length !== 1) throw new BudgetGuardError("unknown procurement");
      const budget = procurement.rows[0]!.budget as string;

      // Idempotency: the same key for the same request returns the same reservation and counts once.
      const existing = await db.query(
        `SELECT ${COLUMNS}, (amount = $2::numeric) AS same_amount FROM budget_reservations WHERE idempotency_key = $1`,
        [key, amount],
      );
      const found = existing.rows[0];
      if (found !== undefined) {
        const reservation = toReservation(found);
        if (reservation.procurementId !== procurementId || reservation.agentId !== agentId || found.same_amount !== true) {
          throw new BudgetGuardError("idempotency key was already used for a different request");
        }
        return { ok: true, reservation, repeated: true };
      }

      // 1C owner-configured limits, judged inside this transaction after the procurement lock. The per-transaction cap needs
      // no extra lock. The monthly cap spans every procurement of the owner, so reserves on different procurements are
      // serialised per owner by a transaction-scoped advisory lock (released at COMMIT/ROLLBACK; the procurement lock is
      // always taken first, so there is one lock order). Month = Asia/Colombo calendar month. Exact numeric arithmetic.
      if (ownerLimits?.perTxMinor !== undefined && toMinor(amount) > ownerLimits.perTxMinor) {
        return { ok: false, code: "BUDGET_EXCEEDED", limit: { source: "OWNER_CONFIGURED", kind: "PER_TRANSACTION" } };
      }
      if (ownerLimits?.monthlyMinor !== undefined) {
        const ownerId = procurement.rows[0]!.owner_id as string;
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`owner-limit:${ownerId}`]);
        const month = await db.query(
          `SELECT (COALESCE(SUM(r.amount), 0) + $2::numeric) > $3::numeric AS over
             FROM budget_reservations r JOIN procurements p ON p.id = r.procurement_id
            WHERE p.owner_id = $1 AND r.status IN ('RESERVED', 'COMMITTED')
              AND r.created_at >= (date_trunc('month', $4::timestamptz AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo')
              AND r.created_at <  ((date_trunc('month', $4::timestamptz AT TIME ZONE 'Asia/Colombo') + interval '1 month') AT TIME ZONE 'Asia/Colombo')`,
          [ownerId, amount, minorToDecimal(ownerLimits.monthlyMinor), clock().toISOString()],
        );
        if (month.rows[0]!.over === true) return { ok: false, code: "BUDGET_EXCEEDED", limit: { source: "OWNER_CONFIGURED", kind: "MONTHLY" } };
      }

      // RESERVED and COMMITTED amounts are held. RELEASED amounts are free again. Exact numeric arithmetic in SQL.
      const check = await db.query(
        `SELECT (COALESCE(SUM(amount), 0) + $2::numeric) > $3::numeric AS over
           FROM budget_reservations WHERE procurement_id = $1 AND status IN ('RESERVED', 'COMMITTED')`,
        [procurementId, amount, budget],
      );
      if (check.rows[0]!.over === true) return { ok: false, code: "BUDGET_EXCEEDED" };

      const inserted = await db.query(
        `INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key)
         VALUES ($1, $2, $3::numeric, 'RESERVED', $4) RETURNING ${COLUMNS}`,
        [procurementId, agentId, amount, key],
      );
      return { ok: true, reservation: toReservation(inserted.rows[0]!), repeated: false };
    });
  }

  async function transition(reservationId: string, target: "COMMITTED" | "RELEASED"): Promise<TransitionResult> {
    const id = requireId(reservationId, "reservationId");
    return transaction(async (db) => {
      const result = await db.query(`SELECT ${COLUMNS} FROM budget_reservations WHERE id = $1 FOR UPDATE`, [id]);
      const row = result.rows[0];
      if (row === undefined) return { ok: false, code: "RESERVATION_MISSING" };
      // Repeating the same transition is a success, so an outcome retry (T1.3) can run twice. Any other state
      // means there is no active reservation to move.
      if (row.status === target) return { ok: true, reservation: toReservation(row) };
      if (row.status !== "RESERVED") return { ok: false, code: "RESERVATION_MISSING" };
      // F9 (Blueprint 6.2 / 6.4): never release a reservation under an action whose external call is in flight or whose
      // result is unknown. execute and reconcile set the action's terminal status in the same transaction BEFORE they
      // release, so their own release passes. The reservation row is already locked here, and execute locks the same row
      // before it sets EXECUTING, so this read cannot interleave with that transition. A plain read takes no row lock,
      // so the lock order (actions, grants, approvals, reservations) is unchanged.
      if (target === "RELEASED") {
        const inFlight = await db.query(
          "SELECT 1 FROM actions WHERE reservation_id = $1 AND status IN ('EXECUTING', 'UNKNOWN') LIMIT 1",
          [id],
        );
        if (inFlight.rows.length > 0) return { ok: false, code: "RESERVATION_IN_USE" };
      }
      const updated = await db.query(`UPDATE budget_reservations SET status = $2 WHERE id = $1 RETURNING ${COLUMNS}`, [id, target]);
      return { ok: true, reservation: toReservation(updated.rows[0]!) };
    });
  }

  return {
    async reserve(procurementId, agentId, amountLkr, idempotencyKey) {
      const pid = requireId(procurementId, "procurementId");
      const aid = requireId(agentId, "agentId");
      if (!positiveLkrAmountSchema.safeParse(amountLkr).success) throw new BudgetGuardError("amountLkr must be a positive LKR amount with at most 2 decimals");
      if (typeof idempotencyKey !== "string" || idempotencyKey === "" || idempotencyKey.length > 200) {
        throw new BudgetGuardError("idempotencyKey must be a non-empty string of at most 200 characters");
      }
      try {
        return await reserveOnce(pid, aid, amountLkr, idempotencyKey);
      } catch (error) {
        // Two calls with the same key on different procurements take different locks and can race on the unique
        // key. The loser's transaction is rolled back; run it once more and it finds the winner's row.
        if (!isUniqueViolation(error)) throw error;
        return reserveOnce(pid, aid, amountLkr, idempotencyKey);
      }
    },
    commit: (reservationId) => transition(reservationId, "COMMITTED"),
    release: (reservationId) => transition(reservationId, "RELEASED"),
  };
}
