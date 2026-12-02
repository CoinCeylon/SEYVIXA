// services/budget/src/read.ts — Read-Only getBudget Helper (T4.3, Blueprint §6.4, guide §6.4)
// Takes no locks (no FOR UPDATE) and writes nothing.
// Returns total, reserved, committed, remaining and the reservation list for the Screen 2 gauge.

import {
  idSchema,
  budgetSummarySchema,
  type BudgetSummary,
  type BudgetReservation,
} from "@seyvixa/shared";
import { BudgetGuardError, type TxClient } from "./guard.ts";

const requireId = (value: unknown, name: string): string => {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) throw new BudgetGuardError(`${name} must be a valid id`);
  return parsed.data.toLowerCase();
};

const toCents = (amountStr: string): bigint => {
  const [whole = "0", dec = "00"] = amountStr.trim().split(".");
  const paddedDec = (dec + "00").slice(0, 2);
  const sign = whole.startsWith("-") ? -1n : 1n;
  const absWhole = whole.replace(/^-/, "");
  return sign * (BigInt(absWhole) * 100n + BigInt(paddedDec));
};

const fromCents = (cents: bigint): string => {
  const isNegative = cents < 0n;
  const absCents = isNegative ? -cents : cents;
  const whole = absCents / 100n;
  const dec = absCents % 100n;
  const decStr = dec < 10n ? `0${dec}` : `${dec}`;
  return `${isNegative ? "-" : ""}${whole}.${decStr}`;
};

/**
 * Read-only budget summary lookup for a procurement (T4.3).
 * Takes NO locks and writes nothing.
 * Returns exact schema-validated BudgetSummary for Screen 2's BudgetGauge.
 */
export async function getBudget(
  db: TxClient,
  procurementId: string
): Promise<BudgetSummary> {
  const pid = requireId(procurementId, "procurementId");

  // 1. Fetch procurement total budget (no lock)
  const procurementRes = await db.query(
    "SELECT budget::text AS total_budget_lkr FROM procurements WHERE id = $1",
    [pid]
  );

  if (procurementRes.rows.length === 0) {
    throw new BudgetGuardError("unknown procurement");
  }

  const totalBudgetLkr = procurementRes.rows[0]!.total_budget_lkr as string;

  // 2. Fetch all reservations for this procurement (no lock)
  const reservationsRes = await db.query(
    `SELECT id, procurement_id, agent_id, amount::text AS amount, status, idempotency_key
     FROM budget_reservations
     WHERE procurement_id = $1
     ORDER BY id ASC`,
    [pid]
  );

  const reservations = reservationsRes.rows as unknown as BudgetReservation[];

  // 3. Compute exact totals using integer BigInt cents (avoids precision loss)
  const totalCents = toCents(totalBudgetLkr);
  let reservedCents = 0n;
  let committedCents = 0n;

  for (const r of reservations) {
    const amountCents = toCents(r.amount);
    if (r.status === "RESERVED") {
      reservedCents += amountCents;
    } else if (r.status === "COMMITTED") {
      committedCents += amountCents;
    }
    // RELEASED amounts are not counted, so they remain free
  }

  const heldCents = reservedCents + committedCents;
  const remainingCents = totalCents > heldCents ? totalCents - heldCents : 0n;

  const rawSummary = {
    procurement_id: pid,
    total_budget_lkr: fromCents(totalCents),
    reserved_lkr: fromCents(reservedCents),
    committed_lkr: fromCents(committedCents),
    remaining_lkr: fromCents(remainingCents),
    reservations,
  };

  return budgetSummarySchema.parse(rawSummary);
}

/**
 * Curried helper to inject into Fastify app (buildApp)
 */
export function createGetBudget(
  db: TxClient
): (procurementId: string) => Promise<BudgetSummary> {
  return (procurementId: string) => getBudget(db, procurementId);
}
