// Cross-path lock-ordering stress test (real multi-connection PostgreSQL). Races, on the SAME rows, the code paths
// that take row locks in different tables:
//   execute            actions -> agent_grants -> approvals -> budget_reservations
//   agent revoke       agents  -> agent_grants
//   agent suspend      agents
//   budget release     budget_reservations (BudgetGuard.transition)
// A lock-order cycle would surface as PostgreSQL 40P01 (deadlock_detected), which the gateway turns into INTERNAL_ERROR
// or a thrown error; a hang would trip the timeout. Not covered: the escrow settlement lock (needs a chain port) and
// the budget guard's procurement-row lock path (no route in this test takes it). See the tracker.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { createBudgetGuard } from "@seyvixa/budget";
import { createAgent } from "../src/agent-auth.ts";
import { buildApp } from "../src/app.ts";
import { createGrant } from "../src/grants.ts";
import { ESCROW_SCRIPT_ADDRESS } from "../test-support/chain-helpers.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const KEY = "cross-path-lock-ordering-key-not-a-secret";
const NOW = new Date("2026-12-10T10:00:00.000Z");
const SCOPES = ["supplier:search", "quote:read", "file:read", "proposal:prepare", "resource:suppliers/*", "resource:quotes/*"];
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const withTimeout = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`TIMEOUT (possible deadlock/hang): ${what}`)), ms))]);

describe("cross-path lock ordering (real pg.Pool)", () => {
  let pool: InstanceType<typeof pg.Pool>;
  // The gateway fails closed and hides the cause (INTERNAL_ERROR), so record every error thrown inside a transaction.
  const txErrors: { code?: string; message: string }[] = [];
  const observed: ReturnType<typeof poolTransaction> = (fn) =>
    poolTransaction(pool)(fn).catch((e: unknown) => {
      txErrors.push({ code: (e as { code?: string }).code, message: String((e as Error).message) });
      throw e;
    });
  const ids = { owners: [] as string[], agents: [] as string[], procs: [] as string[], suppliers: [] as string[] };

  before(() => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
  });

  after(async () => {
    const attempt = async (sql: string, values: unknown[]) => {
      try {
        await pool.query(sql, values);
      } catch {
        // best-effort cleanup
      }
    };
    for (const p of ids.procs) {
      await attempt("DELETE FROM policy_events WHERE procurement_id = $1", [p]);
      await attempt("DELETE FROM budget_ledger_entries WHERE procurement_id = $1", [p]);
      await attempt("DELETE FROM actions WHERE procurement_id = $1", [p]);
      await attempt("DELETE FROM budget_reservations WHERE procurement_id = $1", [p]);
      await attempt("DELETE FROM supplier_quotes WHERE procurement_id = $1", [p]);
    }
    for (const a of ids.agents) {
      await attempt("DELETE FROM policy_events WHERE agent_id = $1", [a]);
      await attempt("DELETE FROM agent_registry_audit WHERE agent_id = $1", [a]);
      await attempt("DELETE FROM agent_grants WHERE agent_id = $1", [a]);
      await attempt("DELETE FROM agents WHERE id = $1", [a]);
    }
    for (const p of ids.procs) await attempt("DELETE FROM procurements WHERE id = $1", [p]);
    for (const s of ids.suppliers) await attempt("DELETE FROM suppliers WHERE id = $1", [s]);
    for (const o of ids.owners) await attempt("DELETE FROM users WHERE id = $1", [o]);
    await pool.end();
  });

  async function fixture() {
    const owner = await pool.query("INSERT INTO users (name, role) VALUES ('Lock Order Owner', 'owner') RETURNING id");
    const ownerId = String(owner.rows[0]!.id);
    ids.owners.push(ownerId);
    const app = buildApp({
      db: pool,
      ownerId,
      ownerLogin: { login: "lock-owner", password: "lock-owner-password-123" },
      integrityKey: KEY,
      transaction: observed,
      secureCookie: false,
      logger: false,
      now: () => NOW,
      escrow: { scriptAddress: ESCROW_SCRIPT_ADDRESS, amountTada: "5.000000" },
    });
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { login: "lock-owner", password: "lock-owner-password-123" } });
    assert.equal(login.statusCode, 200);
    const raw = login.headers["set-cookie"];
    const cookie = (Array.isArray(raw) ? raw[0]! : String(raw)).split(";")[0]!;

    const created = await createAgent(pool, { name: `Lock Order Agent ${Date.now()}-${Math.random()}` });
    const agent = { id: created.id };
    const token = created.token;
    ids.agents.push(agent.id);
    await createGrant(
      pool,
      { ownerId, agentId: agent.id, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date("2027-01-15T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );

    const supplier = await pool.query("INSERT INTO suppliers (name, payee_address) VALUES ('Lock Order Supplier', $1) RETURNING id", [PAYEE]);
    const supplierId = String(supplier.rows[0]!.id);
    ids.suppliers.push(supplierId);
    const proc = await pool.query("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Lock order', 150000.00, 'OPEN') RETURNING id", [ownerId]);
    const procurementId = String(proc.rows[0]!.id);
    ids.procs.push(procurementId);
    const quote = await pool.query(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3) RETURNING id",
      [procurementId, supplierId, JSON.stringify({ item: "Linen", quantity: 10, total_lkr: "70000.00" })],
    );
    const reservation = await pool.query(
      "INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key) VALUES ($1, $2, 70000.00, 'RESERVED', $3) RETURNING id",
      [procurementId, agent.id, `k-${Math.random()}`],
    );
    const reservationId = String(reservation.rows[0]!.id);

    const headers = { authorization: `Bearer ${token}` };
    const evaluated = await app.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers,
      payload: {
        tool: "PROPOSE_PURCHASE",
        resource: `quotes/${supplierId}`,
        parameters: { procurement_id: procurementId, quote_id: String(quote.rows[0]!.id), total_lkr: "70000.00" },
      },
    });
    assert.equal(evaluated.statusCode, 200);
    const body = evaluated.json();
    assert.equal(body.decision, "ALLOW");
    return { app, cookie, agentId: agent.id as string, actionId: body.action_id as string, ticket: body.ticket as string, headers, reservationId };
  }

  const jitter = () => new Promise<void>((r) => setTimeout(r, Math.floor(Math.random() * 60)));
  const delayed = <T>(op: () => Promise<T>) => jitter().then(op);

  test("control: execute alone on a fixture succeeds and commits the reservation (the race below is not vacuous)", async () => {
    const f = await fixture();
    const res = await f.app.inject({ method: "POST", url: "/api/actions/execute", headers: f.headers, payload: { action_id: f.actionId, ticket: f.ticket } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal((await pool.query("SELECT status FROM actions WHERE id = $1", [f.actionId])).rows[0]!.status, "SUCCEEDED");
    assert.equal((await pool.query("SELECT status FROM budget_reservations WHERE id = $1", [f.reservationId])).rows[0]!.status, "COMMITTED");
  });

  test("5 rounds x 12 fixtures x (execute | revoke | suspend | budget release), execute first, others 0-60 ms jitter: no deadlock, no hang, consistent end state", async () => {
    const guard = createBudgetGuard(poolTransaction(pool));
    const tally: Record<string, number> = {};
    let knownRace500 = 0;
    for (let round = 0; round < 5; round += 1) {
      const fixtures = [];
      for (let i = 0; i < 12; i += 1) fixtures.push(await fixture());
      const results = await withTimeout(
        Promise.allSettled(
          fixtures.flatMap((f) => [
            f.app.inject({ method: "POST", url: "/api/actions/execute", headers: f.headers, payload: { action_id: f.actionId, ticket: f.ticket } }),
            delayed(() => f.app.inject({ method: "POST", url: `/api/agents/${f.agentId}/revoke`, headers: { cookie: f.cookie }, payload: {} })),
            delayed(() => f.app.inject({ method: "POST", url: `/api/agents/${f.agentId}/suspend`, headers: { cookie: f.cookie }, payload: {} })),
            delayed(() => guard.release(f.reservationId)),
          ]),
        ),
        60_000,
        `round ${round}`,
      );
      const rejected = results.filter((r) => r.status === "rejected");
      assert.equal(rejected.length, 0, "no operation may reject");
      const fivexx = results.filter((r) => r.status === "fulfilled" && typeof (r.value as { statusCode?: number }).statusCode === "number" && (r.value as { statusCode: number }).statusCode >= 500).length;
      // Known, fail-closed race (tracker finding): execute loses to a concurrent budget release, throws "reservation could
      // not move", rolls back and answers 500 INTERNAL_ERROR instead of a 4xx denial. Anything else is a failure.
      const unexpected = txErrors.filter((e) => e.message !== "reservation could not move");
      assert.deepEqual(unexpected, [], "only the known 'reservation could not move' race may throw inside a transaction (no 40P01 deadlock_detected)");
      assert.ok(txErrors.every((e) => e.code !== "40P01"));
      assert.equal(fivexx, txErrors.length, "every 5xx must be explained by a recorded, rolled-back transaction error");
      knownRace500 += fivexx;
      txErrors.length = 0;
      for (const f of fixtures) {
        const action = (await pool.query("SELECT status FROM actions WHERE id = $1", [f.actionId])).rows[0]!.status as string;
        const res = (await pool.query("SELECT status FROM budget_reservations WHERE id = $1", [f.reservationId])).rows[0]!.status as string;
        // An executed purchase must have committed its reservation; a released reservation must not back an executed one.
        if (action === "SUCCEEDED") assert.equal(res, "COMMITTED", "SUCCEEDED action must have a COMMITTED reservation");
        if (res === "RELEASED") assert.notEqual(action, "SUCCEEDED", "a RELEASED reservation cannot back a SUCCEEDED action");
        assert.ok(["APPROVED", "EXECUTING", "SUCCEEDED", "FAILED", "UNKNOWN"].includes(action), `unexpected action status ${action}`);
        tally[`${action}/${res}`] = (tally[`${action}/${res}`] ?? 0) + 1;
      }
    }
    console.log(`end states (action/reservation): ${JSON.stringify(tally)}; known-race 500s: ${knownRace500}`);
  });
});
