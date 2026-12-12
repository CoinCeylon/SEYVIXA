// 1C: owner-level monthly and per-transaction limits, configured by environment (OWNER_CONFIGURED), enforced inside
// BudgetGuard.reserve in the transaction that locks the procurement row. Real Postgres, real pool (several connections),
// committed rows deleted afterwards. LKR is a simulated budget; amounts are integer minor units (cents), never floats.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { BudgetGuardError, createBudgetGuard, parseOwnerLimitsFromEnv, type ReserveResult, type Transaction } from "./index.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set.");

const pool = new pg.Pool({ connectionString: databaseUrl });
const transaction: Transaction = async (fn) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

const owners: string[] = [];
const procurements: string[] = [];
const agents: string[] = [];
const key = () => `ol-${randomUUID()}`;
const one = async (sql: string, values: unknown[] = []): Promise<string> => (await pool.query(sql, values)).rows[0]!.id as string;
const newOwner = async () => {
  const id = await one("INSERT INTO users (name, role) VALUES ('1C owner', 'owner') RETURNING id");
  owners.push(id);
  return id;
};
const newProcurement = async (owner: string, budget = "9000000.00") => {
  const id = await one("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, '1C', $2, 'OPEN') RETURNING id", [owner, budget]);
  procurements.push(id);
  return id;
};
let agent: string;
const seed = (procurement: string, amount: string, status: string, createdAt?: string) =>
  one(
    "INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key, created_at) VALUES ($1, $2, $3::numeric, $4, $5, COALESCE($6::timestamptz, now())) RETURNING id",
    [procurement, agent, amount, status, key(), createdAt ?? null],
  );
const limits = (env: Record<string, string>) => parseOwnerLimitsFromEnv(env);
const guardWith = (env: Record<string, string>, now = "2026-12-15T05:00:00.000Z") =>
  createBudgetGuard(transaction, { ownerLimits: limits(env), now: () => new Date(now) });
const okCount = (r: ReserveResult[]) => r.filter((x) => x.ok).length;

beforeEach(async () => {
  agent = await one("INSERT INTO agents (name, status) VALUES ('1C agent', 'ACTIVE') RETURNING id");
  agents.push(agent);
});
afterEach(async () => {
  await pool.query("DELETE FROM budget_reservations WHERE procurement_id = ANY($1::uuid[])", [procurements]);
  await pool.query("DELETE FROM procurements WHERE id = ANY($1::uuid[])", [procurements]);
  await pool.query("DELETE FROM agents WHERE id = ANY($1::uuid[])", [agents]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [owners]);
  procurements.length = 0;
  agents.length = 0;
  owners.length = 0;
});
after(async () => {
  await pool.end();
});

describe("1C owner limits: configuration (fail closed)", () => {
  test("unset or empty means no owner limit", () => {
    assert.equal(parseOwnerLimitsFromEnv({}), undefined);
    assert.equal(parseOwnerLimitsFromEnv({ OWNER_MONTHLY_LIMIT_LKR: "", OWNER_PER_TX_LIMIT_LKR: "" }), undefined);
  });
  test("valid decimal strings become integer minor units (cents), exactly", () => {
    assert.deepEqual(limits({ OWNER_MONTHLY_LIMIT_LKR: "1000000.01", OWNER_PER_TX_LIMIT_LKR: "250" }), {
      monthlyMinor: 100000001n,
      perTxMinor: 25000n,
    });
    assert.deepEqual(limits({ OWNER_PER_TX_LIMIT_LKR: "0.01" }), { perTxMinor: 1n });
    // beyond Number.MAX_SAFE_INTEGER cents: still exact because no float is involved
    assert.deepEqual(limits({ OWNER_MONTHLY_LIMIT_LKR: "90071992547409.93" }), { monthlyMinor: 9007199254740993n });
  });
  test("malformed, zero, negative, over-precise or non-decimal values refuse (the process must not start)", () => {
    for (const bad of ["abc", "-1", "-0.01", "0", "0.00", "1e3", "1,000", "10.001", "1000.0.0", "+5", "NaN", "Infinity", "0x10", "1 000"]) {
      assert.throws(() => limits({ OWNER_MONTHLY_LIMIT_LKR: bad }), BudgetGuardError, `monthly ${bad}`);
      assert.throws(() => limits({ OWNER_PER_TX_LIMIT_LKR: bad }), BudgetGuardError, `per-tx ${bad}`);
    }
  });
  test("a per-transaction cap above the monthly cap is refused as inconsistent", () => {
    assert.throws(() => limits({ OWNER_MONTHLY_LIMIT_LKR: "100.00", OWNER_PER_TX_LIMIT_LKR: "100.01" }), BudgetGuardError);
  });
});

describe("1C owner limits: enforcement", () => {
  test("unset changes nothing: a huge reservation still only meets the procurement budget", async () => {
    const owner = await newOwner();
    const p = await newProcurement(owner);
    const guard = createBudgetGuard(transaction);
    assert.equal((await guard.reserve(p, agent, "8999999.99", key())).ok, true);
    assert.deepEqual(await guard.reserve(p, agent, "0.02", key()), { ok: false, code: "BUDGET_EXCEEDED" });
  });

  test("per-transaction cap: exactly at the cap passes, one cent over is denied and labelled OWNER_CONFIGURED, nothing is stored", async () => {
    const owner = await newOwner();
    const p = await newProcurement(owner);
    const guard = guardWith({ OWNER_PER_TX_LIMIT_LKR: "500.00" });
    assert.equal((await guard.reserve(p, agent, "500.00", key())).ok, true);
    const over = await guard.reserve(p, agent, "500.01", key());
    assert.deepEqual(over, { ok: false, code: "BUDGET_EXCEEDED", limit: { source: "OWNER_CONFIGURED", kind: "PER_TRANSACTION" } });
    const n = await pool.query("SELECT count(*)::int AS n FROM budget_reservations WHERE procurement_id = $1", [p]);
    assert.equal(n.rows[0]!.n, 1);
  });

  test("monthly cap counts every procurement of the same owner; exactly at the cap passes, one cent over is denied; other owners are unaffected", async () => {
    const owner = await newOwner();
    const other = await newOwner();
    const [p1, p2, po] = [await newProcurement(owner), await newProcurement(owner), await newProcurement(other)];
    const guard = guardWith({ OWNER_MONTHLY_LIMIT_LKR: "1000.00" });
    assert.equal((await guard.reserve(p1, agent, "600.00", key())).ok, true);
    assert.equal((await guard.reserve(p2, agent, "400.00", key())).ok, true, "exactly at the monthly cap");
    assert.deepEqual(await guard.reserve(p1, agent, "0.01", key()), {
      ok: false,
      code: "BUDGET_EXCEEDED",
      limit: { source: "OWNER_CONFIGURED", kind: "MONTHLY" },
    });
    assert.equal((await guard.reserve(po, agent, "1000.00", key())).ok, true, "another owner has its own month");
  });

  test("RESERVED and COMMITTED count, RELEASED does not", async () => {
    const owner = await newOwner();
    const p = await newProcurement(owner);
    await seed(p, "300.00", "RESERVED");
    await seed(p, "300.00", "COMMITTED");
    await seed(p, "400.00", "RELEASED");
    const guard = guardWith({ OWNER_MONTHLY_LIMIT_LKR: "1000.00" });
    assert.equal((await guard.reserve(p, agent, "400.01", key())).ok, false, "600 held + 400.01 > 1000");
    assert.equal((await guard.reserve(p, agent, "400.00", key())).ok, true, "released 400 is free again");
  });

  test("month boundary is Asia/Colombo midnight (+05:30): 18:29:59Z is still December, 18:30:00Z is January", async () => {
    const owner = await newOwner();
    const p = await newProcurement(owner);
    await seed(p, "900.00", "COMMITTED", "2026-12-31T18:29:59.000Z");
    const cap = { OWNER_MONTHLY_LIMIT_LKR: "1000.00" };
    const inDecember = await guardWith(cap, "2026-12-31T18:29:59.000Z").reserve(p, agent, "100.01", key());
    assert.equal(inDecember.ok, false, "the 900 reserved at 18:29:59Z counts in the same Colombo month");
    const inJanuary = await guardWith(cap, "2026-12-31T18:30:00.000Z").reserve(p, agent, "100.01", key());
    assert.equal(inJanuary.ok, true, "at 18:30:00Z a new Colombo month has begun and the old 900 no longer counts");
    await seed(p, "900.00", "COMMITTED", "2026-12-31T18:30:00.000Z");
    const exactStart = await guardWith(cap, "2026-12-31T18:30:00.000Z").reserve(p, agent, "100.01", key());
    assert.equal(exactStart.ok, false, "a reservation created exactly at the month start belongs to the new month");
  });

  test("an idempotent replay of an existing reservation is not re-judged against the limit", async () => {
    const owner = await newOwner();
    const p = await newProcurement(owner);
    const k = key();
    const first = await guardWith({ OWNER_MONTHLY_LIMIT_LKR: "1000.00" }).reserve(p, agent, "1000.00", k);
    assert.ok(first.ok);
    const again = await guardWith({ OWNER_MONTHLY_LIMIT_LKR: "1000.00" }).reserve(p, agent, "1000.00", k);
    assert.ok(again.ok && again.repeated);
  });

  test("concurrent reserves across different procurements of one owner cannot exceed the monthly cap (two or more connections)", async () => {
    for (let round = 0; round < 5; round++) {
      const owner = await newOwner();
      const ps: string[] = [];
      for (let i = 0; i < 5; i++) ps.push(await newProcurement(owner));
      const guard = guardWith({ OWNER_MONTHLY_LIMIT_LKR: "1000.00" });
      const results = await Promise.all(Array.from({ length: 20 }, (_, i) => guard.reserve(ps[i % 5]!, agent, "100.00", key())));
      assert.equal(okCount(results), 10, `round ${round}`);
      const sum = await pool.query(
        "SELECT COALESCE(SUM(r.amount), 0)::text AS n FROM budget_reservations r JOIN procurements p ON p.id = r.procurement_id WHERE p.owner_id = $1",
        [owner],
      );
      assert.equal(sum.rows[0]!.n, "1000.00");
    }
  });
});
