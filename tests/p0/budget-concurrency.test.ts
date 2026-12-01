// T4.2 (Blueprint Section 6.4, Section 9 item 8, Section 11 P0-3):
// Proves two parallel budget reservations that together exceed LKR 120,000 can never both succeed.
// Calls only Abdul's public reserve() from services/budget and uses the seeded procurement & agents.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { closeBudgetPool, reserve, type ReserveResult } from "../../services/budget/src/index.ts";

const PROCUREMENT_ID = "40000000-0000-4000-8000-000000000001";
const PROCUREMENT_AGENT_ID = "20000000-0000-4000-8000-000000000001";
const FINANCE_AGENT_ID = "20000000-0000-4000-8000-000000000002";
const BUDGET_LIMIT_LKR = 120000;
const ROUNDS = 20;

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const db = new pg.Client({ connectionString: databaseUrl });

async function cleanupReservations(): Promise<void> {
  await db.query("DELETE FROM budget_reservations WHERE procurement_id = $1", [PROCUREMENT_ID]);
}

async function getReservedTotalLkr(): Promise<number> {
  const { rows } = await db.query(
    "SELECT COALESCE(SUM(amount), 0)::text AS total FROM budget_reservations WHERE procurement_id = $1 AND status = 'RESERVED'",
    [PROCUREMENT_ID],
  );
  return Number(rows[0]!.total);
}

before(async () => {
  await db.connect();
  const { rows } = await db.query(
    "SELECT budget::text AS budget FROM procurements WHERE id = $1",
    [PROCUREMENT_ID],
  );
  assert.equal(
    rows.length,
    1,
    "Seeded procurement not found. Run `pnpm seed` before running T4.2.",
  );
  assert.equal(Number(rows[0]!.budget), BUDGET_LIMIT_LKR);
  await cleanupReservations();
});

after(async () => {
  await cleanupReservations();
  await db.end();
  await closeBudgetPool();
});

describe("P0-3 budget concurrency (T4.2)", () => {
  test("parallel reservations of 70,000 and 65,000 against 120,000 never exceed budget across 20 rounds", async () => {
    for (let round = 1; round <= ROUNDS; round++) {
      await cleanupReservations();

      const keyA = `t42-r${round}-a-${randomUUID()}`;
      const keyB = `t42-r${round}-b-${randomUUID()}`;

      const results: ReserveResult[] = await Promise.all([
        reserve(PROCUREMENT_ID, PROCUREMENT_AGENT_ID, "70000.00", keyA),
        reserve(PROCUREMENT_ID, FINANCE_AGENT_ID, "65000.00", keyB),
      ]);

      const succeeded = results.filter((r) => r.ok);
      const refused = results.filter((r) => !r.ok);

      assert.equal(succeeded.length, 1, `round ${round}: expected exactly 1 success`);
      assert.equal(refused.length, 1, `round ${round}: expected exactly 1 refusal`);
      assert.deepEqual(refused[0], { ok: false, code: "BUDGET_EXCEEDED" });

      const reservedTotal = await getReservedTotalLkr();
      assert.ok(
        reservedTotal <= BUDGET_LIMIT_LKR,
        `round ${round}: reserved total ${reservedTotal} exceeded ${BUDGET_LIMIT_LKR}`,
      );
      assert.equal(
        reservedTotal,
        Number(succeeded[0]!.reservation.amountLkr),
        `round ${round}: reserved total must match the single winning reservation`,
      );
    }
  });
});
