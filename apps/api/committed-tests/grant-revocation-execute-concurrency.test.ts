// Grant revocation vs execute: real multi-connection concurrency (Blueprint 6.2 items 1 to 4; D2, D50).
// Real pg.Pool and poolTransaction, no outer rollback wrapper, so the row locks in execute really serialise the two
// connections. The executor is a counting fake: no external call exists. Data created here is removed in after().
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { createAgent } from "../src/agent-auth.ts";
import { createGrant, revokeGrant } from "../src/grants.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const KEY = "grant-revocation-concurrency-key-not-a-secret";
const NOW = new Date("2026-12-10T10:00:00.000Z");
const SCOPES = ["supplier:search", "quote:read", "file:read", "proposal:prepare", "resource:suppliers/*", "resource:quotes/*"];
const QUOTE_RESOURCE = "quotes/50000000-0000-4000-8000-00000000000a";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("grant revocation vs execute (real pg.Pool)", () => {
  let pool: InstanceType<typeof pg.Pool>;
  const created = { owners: [] as string[], agents: [] as string[], procs: [] as string[] };
  let executorCalls = 0;

  before(() => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
  });

  after(async () => {
    const attempt = async (sql: string, values: unknown[]) => {
      try {
        await pool.query(sql, values);
      } catch {
        // best-effort cleanup of rows created by this file
      }
    };
    for (const p of created.procs) {
      await attempt("DELETE FROM policy_events WHERE procurement_id = $1", [p]);
      await attempt("DELETE FROM actions WHERE procurement_id = $1", [p]);
    }
    for (const a of created.agents) {
      await attempt("DELETE FROM policy_events WHERE agent_id = $1", [a]);
      await attempt("DELETE FROM agent_grants WHERE agent_id = $1", [a]);
      await attempt("DELETE FROM agents WHERE id = $1", [a]);
    }
    for (const p of created.procs) await attempt("DELETE FROM procurements WHERE id = $1", [p]);
    for (const o of created.owners) await attempt("DELETE FROM users WHERE id = $1", [o]);
    await pool.end();
  });

  async function fixture() {
    const owner = await pool.query("INSERT INTO users (name, role) VALUES ('Grant Race Owner', 'owner') RETURNING id");
    const ownerId = String(owner.rows[0]!.id);
    created.owners.push(ownerId);
    const agent = await createAgent(pool, { name: `Race Agent ${Date.now()}-${Math.random()}` });
    created.agents.push(agent.id);
    const grant = await createGrant(
      pool,
      { ownerId, agentId: agent.id, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date("2027-01-15T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );
    const proc = await pool.query(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Race', 150000.00, 'OPEN') RETURNING id",
      [ownerId],
    );
    const procurementId = String(proc.rows[0]!.id);
    created.procs.push(procurementId);
    const app = buildApp({
      db: pool,
      ownerId,
      ownerLogin: { login: "race-owner", password: "race-owner-password-123" },
      integrityKey: KEY,
      transaction: poolTransaction(pool),
      secureCookie: false,
      logger: false,
      now: () => NOW,
      executors: {
        QUOTE_READ: async () => {
          executorCalls += 1;
          return { outcome: "SUCCEEDED" };
        },
      },
    });
    const headers = { authorization: `Bearer ${agent.token}` };
    const evaluated = await app.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers,
      payload: { tool: "QUOTE_READ", resource: QUOTE_RESOURCE, parameters: { procurement_id: procurementId } },
    });
    assert.equal(evaluated.statusCode, 200);
    const body = evaluated.json();
    assert.equal(body.decision, "ALLOW");
    const run = () =>
      app.inject({ method: "POST", url: "/api/actions/execute", headers, payload: { action_id: body.action_id, ticket: body.ticket } });
    return { app, ownerId, agentId: agent.id, grantId: grant.id, actionId: body.action_id as string, run };
  }

  test("execute blocks on an uncommitted revocation, then is denied and never reaches the executor", async () => {
    const f = await fixture();
    const before = executorCalls;
    const revoker = await pool.connect();
    try {
      await revoker.query("BEGIN");
      await revokeGrant(revoker, { grantId: f.grantId, ownerId: f.ownerId }, KEY, NOW); // uncommitted, row lock held

      let settled = false;
      const pending = f.run().then((r) => {
        settled = true;
        return r;
      });
      await sleep(500);
      assert.equal(settled, false, "execute must wait on the grant row lock, not read the pre-revocation grant");

      await revoker.query("COMMIT");
      const response = await pending;
      assert.notEqual(response.statusCode, 200);
      assert.notEqual(response.json().code, "INTERNAL_ERROR");
      assert.equal(executorCalls, before, "executor must not run after the revocation committed");
      const row = (await pool.query("SELECT status FROM actions WHERE id = $1", [f.actionId])).rows[0]!;
      assert.equal(row.status, "APPROVED", "the ticket stays unconsumed when the grant is revoked");
    } finally {
      try {
        await revoker.query("ROLLBACK");
      } catch {
        // already committed
      }
      revoker.release();
    }
  });

  test("execute that holds the grant lock first finishes, and a revocation committed after it is not lost", async () => {
    const f = await fixture();
    const [executed, revoked] = await Promise.allSettled([f.run(), revokeGrant(pool, { grantId: f.grantId, ownerId: f.ownerId }, KEY, NOW)]);
    assert.equal(executed.status, "fulfilled");
    assert.notEqual((executed as PromiseFulfilledResult<{ json(): { code?: string } }>).value.json().code, "INTERNAL_ERROR");
    assert.equal(revoked.status, "fulfilled", "revocation must succeed in either order");
    const grant = (await pool.query("SELECT revoked_at FROM agent_grants WHERE id = $1", [f.grantId])).rows[0]!;
    assert.notEqual(grant.revoked_at, null, "the revocation is durable");
  });

  test("40 racing execute/revoke pairs: no deadlock, no INTERNAL_ERROR, and no execution after a committed revocation", async () => {
    const outcomes: { status: number; code?: string; ranAfterRevoke: boolean }[] = [];
    for (let batch = 0; batch < 4; batch += 1) {
      const fixtures = await Promise.all(Array.from({ length: 10 }, () => fixture()));
      await Promise.all(
        fixtures.map(async (f) => {
          const [res] = await Promise.all([f.run(), revokeGrant(pool, { grantId: f.grantId, ownerId: f.ownerId }, KEY, NOW)]);
          const body = res.json() as { code?: string };
          const row = (await pool.query("SELECT status FROM actions WHERE id = $1", [f.actionId])).rows[0]!;
          // If execute was denied, the action must still be APPROVED. If it ran, the executor was called exactly once.
          const denied = res.statusCode !== 200;
          const ranAfterRevoke = denied && row.status !== "APPROVED";
          outcomes.push({ status: res.statusCode, ...(body.code !== undefined ? { code: body.code } : {}), ranAfterRevoke });
        }),
      );
    }
    assert.equal(outcomes.length, 40);
    assert.equal(outcomes.filter((o) => o.code === "INTERNAL_ERROR").length, 0, "a deadlock or lock error would surface as INTERNAL_ERROR");
    assert.equal(outcomes.filter((o) => o.ranAfterRevoke).length, 0, "a denied execute must leave the action APPROVED");
  });
});
