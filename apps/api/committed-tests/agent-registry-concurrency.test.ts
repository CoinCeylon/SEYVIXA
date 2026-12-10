// PR #214 — Multi-Connection Concurrency Tests for Agent Registry & Centralized Permissions
// Uses a real pg.Pool + poolTransaction(pool) across concurrent HTTP requests (no outer rollback wrapper).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const INTEGRITY_KEY = "pr214-concurrency-test-integrity-key-32ch";
const NOW = new Date("2026-12-10T10:00:00.000Z");
const FUTURE = "2027-01-15T23:59:59.000Z";

describe("PR #214 — Agent Registry & Permissions Concurrency (Real pg.Pool)", () => {
  let pool: InstanceType<typeof pg.Pool>;
  const createdAgentIds: string[] = [];
  const createdProcIds: string[] = [];

  before(async () => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
  });

  after(async () => {
    for (const aid of createdAgentIds) {
      await pool.query("DELETE FROM policy_events WHERE agent_id = $1", [aid]);
    }
    for (const pid of createdProcIds) {
      await pool.query("DELETE FROM policy_events WHERE procurement_id = $1", [pid]);
      await pool.query("DELETE FROM actions WHERE procurement_id = $1", [pid]);
    }
    await pool.end();
  });

  test("10. Concurrent permission updates and revocation serialize cleanly via FOR UPDATE without leaving duplicate active grants", async () => {
    const ownerRes = await pool.query("INSERT INTO users (name, role) VALUES ('Concurrency Owner', 'owner') RETURNING id");
    const ownerId = String(ownerRes.rows[0]!.id);

    const app = buildApp({
      db: pool,
      ownerId,
      ownerLogin: { login: "conc-owner", password: "conc-owner-password-123" },
      integrityKey: INTEGRITY_KEY,
      transaction: poolTransaction(pool),
      secureCookie: false,
      logger: false,
      now: () => NOW,
    });

    try {
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { login: "conc-owner", password: "conc-owner-password-123" },
      });
      assert.equal(loginRes.statusCode, 200);
      const rawCookie = loginRes.headers["set-cookie"];
      const cookie = (Array.isArray(rawCookie) ? rawCookie[0]! : String(rawCookie)).split(";")[0]!;

      const regRes = await app.inject({
        method: "POST",
        url: "/api/agents",
        headers: { cookie },
        payload: { name: `Concurrent Agent ${Date.now()}`, provider: "openai", agent_type: "autonomous" },
      });
      assert.equal(regRes.statusCode, 201);
      const { agent, credential_token: token } = regRes.json();
      createdAgentIds.push(agent.id);

      const procRes = await pool.query(
        "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Concurrent procurement', 50000.00, 'DRAFT') RETURNING id",
        [ownerId],
      );
      const procId = String(procRes.rows[0]!.id);
      createdProcIds.push(procId);

      // Fire 3 concurrent PUT /permissions updates simultaneously across pooled connections
      const [u1, u2, u3] = await Promise.all([
        app.inject({
          method: "PUT",
          url: `/api/agents/${agent.id}/permissions`,
          headers: { cookie },
          payload: { scopes: ["supplier:search", "resource:suppliers/*"], spend_limit: "10000.00", expires_at: FUTURE },
        }),
        app.inject({
          method: "PUT",
          url: `/api/agents/${agent.id}/permissions`,
          headers: { cookie },
          payload: { scopes: ["quote:read", "resource:quotes/*"], spend_limit: "20000.00", expires_at: FUTURE },
        }),
        app.inject({
          method: "PUT",
          url: `/api/agents/${agent.id}/permissions`,
          headers: { cookie },
          payload: { scopes: ["supplier:search", "quote:read", "resource:suppliers/*"], spend_limit: "30000.00", expires_at: FUTURE },
        }),
      ]);
      assert.equal(u1.statusCode, 200);
      assert.equal(u2.statusCode, 200);
      assert.equal(u3.statusCode, 200);

      // Exactly ONE unrevoked grant must remain in PostgreSQL
      const activeGrants = await pool.query(
        "SELECT id FROM agent_grants WHERE agent_id = $1 AND revoked_at IS NULL",
        [agent.id],
      );
      assert.equal(activeGrants.rows.length, 1, "FOR UPDATE serialization must leave exactly one active grant");

      // Race revoke vs permission update + evaluate
      const [revRes, permRace, evalRace] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/agents/${agent.id}/revoke`,
          headers: { cookie },
          payload: { reason: "emergency kill switch" },
        }),
        app.inject({
          method: "PUT",
          url: `/api/agents/${agent.id}/permissions`,
          headers: { cookie },
          payload: { scopes: ["supplier:search", "resource:suppliers/*"], spend_limit: "50000.00", expires_at: FUTURE },
        }),
        app.inject({
          method: "POST",
          url: "/api/actions/evaluate",
          headers: { authorization: `Bearer ${token}` },
          payload: { tool: "SUPPLIER_SEARCH", resource: "suppliers/search", parameters: { procurement_id: procId } },
        }),
      ]);
      assert.equal(revRes.statusCode, 200);
      assert.ok(permRace.statusCode === 200 || permRace.statusCode === 409);
      assert.equal(evalRace.statusCode, 200);

      // Post-race invariant: agent is REVOKED, zero active grants exist, and subsequent evaluate is ALWAYS DENIED
      const postGrants = await pool.query(
        "SELECT id FROM agent_grants WHERE agent_id = $1 AND revoked_at IS NULL",
        [agent.id],
      );
      assert.equal(postGrants.rows.length, 0, "Revoked agent must have zero active grants");

      const postEval = await app.inject({
        method: "POST",
        url: "/api/actions/evaluate",
        headers: { authorization: `Bearer ${token}` },
        payload: { tool: "SUPPLIER_SEARCH", resource: "suppliers/search", parameters: { procurement_id: procId } },
      });
      assert.equal(postEval.statusCode, 200);
      assert.equal(postEval.json().decision, "DENY");
      assert.equal(postEval.json().reason_code, "AGENT_INACTIVE");
    } finally {
      await app.close();
    }
  });
});
