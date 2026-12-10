// PR #214 — AI Agent Registry & Centralized Permission Management Security Tests
// Real PostgreSQL + real Fastify app (`buildApp`). Every test runs inside BEGIN ... ROLLBACK
// with savepoint transactions so no test rows leak into sibling suites.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { buildApp } from "./app.ts";
import { savepointTransaction } from "./execute.ts";
import type { FastifyInstance } from "fastify";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set.");

const KEY = "pr214-test-grant-integrity-key-not-a-secret";
const NOW = new Date("2026-12-10T10:00:00.000Z");
const FUTURE = "2027-01-15T23:59:59.000Z";
const PAST = "2026-01-01T00:00:00.000Z";

let db: InstanceType<typeof pg.Client>;
let ownerAId: string;
let ownerBId: string;
let appA: FastifyInstance;
let appB: FastifyInstance;
let cookieA: string;
let cookieB: string;

async function loginCookie(app: FastifyInstance, login: string, password: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { login, password },
  });
  assert.equal(res.statusCode, 200);
  const raw = res.headers["set-cookie"];
  const header = Array.isArray(raw) ? raw[0] : raw;
  assert.ok(typeof header === "string" && header.includes("sva_session="));
  return header.split(";")[0]!;
}

beforeEach(async () => {
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");

  ownerAId = (await db.query("INSERT INTO users (name, role) VALUES ('Owner A', 'owner') RETURNING id")).rows[0]!.id as string;
  ownerBId = (await db.query("INSERT INTO users (name, role) VALUES ('Owner B', 'owner') RETURNING id")).rows[0]!.id as string;

  const tx = savepointTransaction(db);
  appA = buildApp({
    db,
    ownerId: ownerAId,
    ownerLogin: { login: "owner-a", password: "owner-a-secret-password" },
    integrityKey: KEY,
    transaction: tx,
    secureCookie: false,
    logger: false,
    now: () => NOW,
  });
  appB = buildApp({
    db,
    ownerId: ownerBId,
    ownerLogin: { login: "owner-b", password: "owner-b-secret-password" },
    integrityKey: KEY,
    transaction: tx,
    secureCookie: false,
    logger: false,
    now: () => NOW,
  });
  cookieA = await loginCookie(appA, "owner-a", "owner-a-secret-password");
  cookieB = await loginCookie(appB, "owner-b", "owner-b-secret-password");
});

afterEach(async () => {
  await appA.close();
  await appB.close();
  await db.query("ROLLBACK");
  await db.end();
});

describe("PR #214 — AI Agent Registry & Centralized Permission Management", () => {
  test("1. Agent registration creates owned agent with unverified provider, one-time sva_ token, and audit record", async () => {
    const res = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: {
        name: "Claude Procurement Assistant",
        provider: "anthropic",
        agent_type: "commerce",
        description: "Handles supplier quote collection",
      },
    });
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.equal(body.agent.owner_id, ownerAId);
    assert.equal(body.agent.name, "Claude Procurement Assistant");
    assert.equal(body.agent.provider, "anthropic");
    assert.equal(body.agent.provider_verified, false, "registration must never claim provider is verified");
    assert.equal(body.agent.agent_type, "commerce");
    assert.equal(body.agent.status, "ACTIVE");
    assert.match(body.agent.credential_ref, /^cred_[0-9a-f]{12}$/);
    assert.match(body.credential_token, /^sva_[A-Za-z0-9_-]{43}$/);
    assert.equal("credential_hash" in body.agent, false, "credential_hash must never be returned");
    assert.match(body.trace_id, /^trc_[0-9a-f]{24}$/);

    // Subsequent GET must never return credential_token or credential_hash
    const getRes = await appA.inject({
      method: "GET",
      url: `/api/agents/${body.agent.id}`,
      headers: { cookie: cookieA },
    });
    assert.equal(getRes.statusCode, 200);
    const getBody = getRes.json();
    assert.equal(getBody.agent.id, body.agent.id);
    assert.equal("credential_token" in getBody.agent, false);
    assert.equal("credential_hash" in getBody.agent, false);

    // List returns only owner A's agents
    const listRes = await appA.inject({
      method: "GET",
      url: "/api/agents",
      headers: { cookie: cookieA },
    });
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.json().agents.length, 1);

    // Audit trail recorded AGENT_REGISTERED without leaking token
    const audit = await db.query("SELECT action, decision, detail FROM agent_registry_audit WHERE agent_id = $1", [body.agent.id]);
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0]!.action, "AGENT_REGISTERED");
    assert.equal(audit.rows[0]!.decision, "ALLOW");
    assert.equal(JSON.stringify(audit.rows[0]!.detail).includes(body.credential_token), false);
  });

  test("2. Duplicate registration is rejected per owner (409), allowed for different owner or after revocation", async () => {
    const first = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Gemini Helper", provider: "google" },
    });
    assert.equal(first.statusCode, 201);
    const firstId = first.json().agent.id;

    // Duplicate (case-insensitive) for same owner -> 409
    const dup = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "gemini helper", provider: "google" },
    });
    assert.equal(dup.statusCode, 409);
    assert.equal(dup.json().error, "AGENT_ALREADY_EXISTS");

    // Different owner can register the same name
    const ownerBAgent = await appB.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieB },
      payload: { name: "Gemini Helper", provider: "google" },
    });
    assert.equal(ownerBAgent.statusCode, 201);

    // After revoking Owner A's agent, Owner A may re-register the name
    const rev = await appA.inject({
      method: "POST",
      url: `/api/agents/${firstId}/revoke`,
      headers: { cookie: cookieA },
      payload: { reason: "retiring old instance" },
    });
    assert.equal(rev.statusCode, 200);

    const reReg = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Gemini Helper", provider: "google" },
    });
    assert.equal(reReg.statusCode, 201);
    assert.notEqual(reReg.json().agent.id, firstId);
  });

  test("3. Cross-owner agent access is denied (404) across all endpoints and logged as UNAUTHORIZED_ATTEMPT", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Owner A Private Agent", provider: "openai" },
    });
    assert.equal(created.statusCode, 201);
    const agentId = created.json().agent.id;

    // Owner B list must not contain Owner A's agent
    const listB = await appB.inject({ method: "GET", url: "/api/agents", headers: { cookie: cookieB } });
    assert.equal(listB.statusCode, 200);
    assert.equal(listB.json().agents.length, 0);

    // Owner B attempts GET, PATCH, suspend, reactivate, revoke, GET/PUT permissions, and legacy POST grants
    const attempts: Array<{ method: "GET" | "PATCH" | "POST" | "PUT"; url: string; payload?: Record<string, unknown> }> = [
      { method: "GET", url: `/api/agents/${agentId}` },
      { method: "PATCH", url: `/api/agents/${agentId}`, payload: { description: "hijacked" } },
      { method: "POST", url: `/api/agents/${agentId}/suspend`, payload: {} },
      { method: "POST", url: `/api/agents/${agentId}/reactivate`, payload: {} },
      { method: "POST", url: `/api/agents/${agentId}/revoke`, payload: {} },
      { method: "GET", url: `/api/agents/${agentId}/permissions` },
      {
        method: "PUT",
        url: `/api/agents/${agentId}/permissions`,
        payload: { scopes: ["supplier:search", "resource:quotes/*"], spend_limit: "1000.00", expires_at: FUTURE },
      },
      {
        method: "POST",
        url: `/api/agents/${agentId}/grants`,
        payload: { scopes: ["supplier:search", "resource:quotes/*"], spend_limit: "1000.00", expires_at: FUTURE },
      },
    ];

    for (const req of attempts) {
      const res = await appB.inject({
        method: req.method,
        url: req.url,
        headers: { cookie: cookieB },
        ...(req.payload !== undefined ? { payload: req.payload } : {}),
      });
      assert.equal(res.statusCode, 404, `Expected 404 for cross-owner ${req.method} ${req.url}`);
    }

    const unauthRows = await db.query(
      "SELECT action, decision FROM agent_registry_audit WHERE owner_id = $1 AND agent_id = $2 AND action = 'UNAUTHORIZED_ATTEMPT'",
      [ownerBId, agentId],
    );
    assert.equal(unauthRows.rows.length, attempts.length);
    for (const row of unauthRows.rows) {
      assert.equal(row.decision, "DENY");
    }
  });

  test("4. Unauthorized callers & agent bearer tokens cannot access registry or modify their own permissions (401)", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Self-Escalation Tester", provider: "custom" },
    });
    assert.equal(created.statusCode, 201);
    const { agent, credential_token: token } = created.json();

    const agentBearer = { authorization: `Bearer ${token}` };

    // Agent tries to modify its own permissions, reactivate itself, or register a peer
    const selfPerm = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: agentBearer,
      payload: { scopes: ["supplier:search", "finance:spend", "resource:quotes/*"], spend_limit: "999999.00", expires_at: FUTURE },
    });
    assert.equal(selfPerm.statusCode, 401);

    const selfReg = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: agentBearer,
      payload: { name: "Rogue Clone" },
    });
    assert.equal(selfReg.statusCode, 401);

    const noAuthList = await appA.inject({ method: "GET", url: "/api/agents" });
    assert.equal(noAuthList.statusCode, 401);
  });

  test("5 & 9. Suspension immediately denies execution at Policy Gateway (AGENT_INACTIVE); reactivation restores access", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Lifecycle Agent", provider: "openai" },
    });
    const { agent, credential_token: token } = created.json();

    // Create an owned procurement so SUPPLIER_SEARCH builds a real action record at Policy Gateway
    const procId = (
      await db.query(
        "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Buy towels', 50000.00, 'DRAFT') RETURNING id",
        [ownerAId],
      )
    ).rows[0]!.id as string;

    // Grant supplier:search + resource:suppliers/*
    const permRes = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: {
        scopes: ["supplier:search", "resource:suppliers/*"],
        spend_limit: "50000.00",
        expires_at: FUTURE,
      },
    });
    assert.equal(permRes.statusCode, 200);

    // Baseline: ACTIVE agent is ALLOWED at Policy Gateway
    const evalAllow = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "SUPPLIER_SEARCH", resource: "suppliers/search", parameters: { procurement_id: procId } },
    });
    assert.equal(evalAllow.statusCode, 200);
    assert.equal(evalAllow.json().decision, "ALLOW");

    // Verify last_activity_at was updated
    const afterAct = await appA.inject({ method: "GET", url: `/api/agents/${agent.id}`, headers: { cookie: cookieA } });
    assert.ok(afterAct.json().agent.last_activity_at !== null);

    // Suspend agent
    const suspRes = await appA.inject({
      method: "POST",
      url: `/api/agents/${agent.id}/suspend`,
      headers: { cookie: cookieA },
      payload: { reason: "anomalous behavior" },
    });
    assert.equal(suspRes.statusCode, 200);
    assert.equal(suspRes.json().agent.status, "SUSPENDED");

    // Suspended agent is DENIED immediately at Policy Gateway
    const evalSusp = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "SUPPLIER_SEARCH", resource: "suppliers/search", parameters: { procurement_id: procId } },
    });
    assert.equal(evalSusp.statusCode, 200);
    assert.equal(evalSusp.json().decision, "DENY");
    assert.equal(evalSusp.json().reason_code, "AGENT_INACTIVE");

    // Reactivate agent -> allowed again
    const reactRes = await appA.inject({
      method: "POST",
      url: `/api/agents/${agent.id}/reactivate`,
      headers: { cookie: cookieA },
      payload: { reason: "cleared after review" },
    });
    assert.equal(reactRes.statusCode, 200);
    assert.equal(reactRes.json().agent.status, "ACTIVE");

    const evalAfterReact = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "SUPPLIER_SEARCH", resource: "suppliers/search", parameters: { procurement_id: procId } },
    });
    assert.equal(evalAfterReact.statusCode, 200);
    assert.equal(evalAfterReact.json().decision, "ALLOW");
  });

  test("6. Revocation is irreversible, revokes all active grants immediately, and permanently blocks execution", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Revocable Agent", provider: "mcp" },
    });
    const { agent, credential_token: token } = created.json();

    await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: { scopes: ["supplier:search", "resource:quotes/*"], spend_limit: "25000.00", expires_at: FUTURE },
    });

    const revRes = await appA.inject({
      method: "POST",
      url: `/api/agents/${agent.id}/revoke`,
      headers: { cookie: cookieA },
      payload: { reason: "compromised credential" },
    });
    assert.equal(revRes.statusCode, 200);
    assert.equal(revRes.json().agent.status, "REVOKED");
    assert.ok(revRes.json().agent.revoked_at !== null);
    assert.equal(revRes.json().revoked_grants, 1);

    // Cannot reactivate, update, or grant permissions on a revoked agent (409)
    const react = await appA.inject({ method: "POST", url: `/api/agents/${agent.id}/reactivate`, headers: { cookie: cookieA }, payload: {} });
    assert.equal(react.statusCode, 409);
    const upd = await appA.inject({ method: "PATCH", url: `/api/agents/${agent.id}`, headers: { cookie: cookieA }, payload: { description: "x" } });
    assert.equal(upd.statusCode, 409);
    const perm = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: { scopes: ["supplier:search", "resource:quotes/*"], spend_limit: "100.00", expires_at: FUTURE },
    });
    assert.equal(perm.statusCode, 409);

    // Policy Gateway denies with AGENT_INACTIVE
    const evalRev = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "SUPPLIER_SEARCH", resource: "quotes/rice", parameters: {} },
    });
    assert.equal(evalRev.statusCode, 200);
    assert.equal(evalRev.json().decision, "DENY");
    assert.equal(evalRev.json().reason_code, "AGENT_INACTIVE");
  });

  test("7. Immediate permission revocation and narrowing take effect instantly on Policy Gateway", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Scoped Agent", provider: "anthropic" },
    });
    const { agent, credential_token: token } = created.json();

    const procId = (
      await db.query(
        "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Buy linen', 80000.00, 'DRAFT') RETURNING id",
        [ownerAId],
      )
    ).rows[0]!.id as string;
    const supplierId = (
      await db.query("INSERT INTO suppliers (name) VALUES ('Lanka Textiles') RETURNING id")
    ).rows[0]!.id as string;

    // Grant both supplier:search and quote:read + new extended scopes (file:write, document:share, api:call, finance:spend)
    const grant1 = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: {
        scopes: ["supplier:search", "quote:read", "file:write", "document:share", "api:call", "finance:spend", "resource:quotes/*"],
        spend_limit: "80000.00",
        expires_at: FUTURE,
      },
    });
    assert.equal(grant1.statusCode, 200);
    assert.equal(grant1.json().grant.active, true);

    // Narrow permissions: remove supplier:search, keep only quote:read
    const narrow = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: {
        scopes: ["quote:read", "resource:quotes/*"],
        spend_limit: "10000.00",
        expires_at: FUTURE,
      },
    });
    assert.equal(narrow.statusCode, 200);
    assert.equal(narrow.json().revoked_previous, 1);

    // supplier:search is immediately DENIED (TOOL_OUT_OF_SCOPE)
    const evalSearch = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "SUPPLIER_SEARCH", resource: "suppliers/search", parameters: { procurement_id: procId } },
    });
    assert.equal(evalSearch.json().decision, "DENY");
    assert.equal(evalSearch.json().reason_code, "TOOL_OUT_OF_SCOPE");

    // quote:read still ALLOWED
    const evalRead = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "QUOTE_READ", resource: `quotes/${supplierId}`, parameters: { procurement_id: procId } },
    });
    assert.equal(evalRead.statusCode, 200);
    assert.equal(evalRead.json().decision, "ALLOW");

    // Revoke all permissions immediately
    const revokeAll = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: { revoke_all: true },
    });
    assert.equal(revokeAll.statusCode, 200);
    assert.equal(revokeAll.json().grant, null);
    assert.equal(revokeAll.json().revoked_previous, 1);

    // quote:read is now DENIED with GRANT_REVOKED
    const evalRevoked = await appA.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers: { authorization: `Bearer ${token}` },
      payload: { tool: "QUOTE_READ", resource: `quotes/${supplierId}`, parameters: { procurement_id: procId } },
    });
    assert.equal(evalRevoked.json().decision, "DENY");
    assert.equal(evalRevoked.json().reason_code, "GRANT_REVOKED");
  });

  test("8. Invalid scopes, protected payroll.csv resource, and expired grant dates are rejected", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Validation Agent" },
    });
    const agentId = created.json().agent.id;

    // Protected resource payroll.csv rejected
    const payrollRes = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agentId}/permissions`,
      headers: { cookie: cookieA },
      payload: { scopes: ["file:read", "resource:payroll.csv"], spend_limit: "1000.00", expires_at: FUTURE },
    });
    assert.equal(payrollRes.statusCode, 400);
    assert.equal(payrollRes.json().error, "INVALID_SCOPES");

    // Unknown scope rejected
    const badScope = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agentId}/permissions`,
      headers: { cookie: cookieA },
      payload: { scopes: ["admin:root", "resource:quotes/*"], spend_limit: "1000.00", expires_at: FUTURE },
    });
    assert.equal(badScope.statusCode, 400);
    assert.equal(badScope.json().error, "INVALID_SCOPES");

    // Past expiry date rejected
    const pastExpiry = await appA.inject({
      method: "PUT",
      url: `/api/agents/${agentId}/permissions`,
      headers: { cookie: cookieA },
      payload: { scopes: ["supplier:search", "resource:quotes/*"], spend_limit: "1000.00", expires_at: PAST },
    });
    assert.equal(pastExpiry.statusCode, 400);
  });

  test("11 & 12. Audit trail is append-only (UPDATE/DELETE blocked by trigger) and never leaks credentials or hashes", async () => {
    const created = await appA.inject({
      method: "POST",
      url: "/api/agents",
      headers: { cookie: cookieA },
      payload: { name: "Audit Integrity Agent", provider: "google" },
    });
    const { agent, credential_token: token } = created.json();

    await appA.inject({
      method: "PATCH",
      url: `/api/agents/${agent.id}`,
      headers: { cookie: cookieA },
      payload: { description: "Updated metadata" },
    });
    await appA.inject({
      method: "PUT",
      url: `/api/agents/${agent.id}/permissions`,
      headers: { cookie: cookieA },
      payload: { scopes: ["tool:execute", "resource:quotes/*"], spend_limit: "5000.00", expires_at: FUTURE },
    });

    const auditRows = await db.query(
      "SELECT id, action, trace_id, detail FROM agent_registry_audit WHERE agent_id = $1 ORDER BY created_at ASC",
      [agent.id],
    );
    assert.equal(auditRows.rows.length, 3);
    assert.deepEqual(
      auditRows.rows.map((r) => r.action),
      ["AGENT_REGISTERED", "AGENT_UPDATED", "PERMISSIONS_GRANTED"],
    );

    // Fetch stored credential_hash directly to prove it never leaks into audit detail or API responses
    const hashRow = (await db.query("SELECT credential_hash FROM agents WHERE id = $1", [agent.id])).rows[0]!;
    const storedHash = String(hashRow.credential_hash);
    const serializedAudit = JSON.stringify(auditRows.rows);
    assert.equal(serializedAudit.includes(token), false, "raw token must never appear in audit log");
    assert.equal(serializedAudit.includes(storedHash), false, "credential hash must never appear in audit log");

    // Append-only trigger blocks UPDATE and DELETE
    const auditId = auditRows.rows[0]!.id;
    await db.query("SAVEPOINT sp_audit_update");
    await assert.rejects(
      db.query("UPDATE agent_registry_audit SET action = 'AGENT_REVOKED' WHERE id = $1", [auditId]),
      /immutable and append-only/i,
    );
    await db.query("ROLLBACK TO SAVEPOINT sp_audit_update");

    await db.query("SAVEPOINT sp_audit_delete");
    await assert.rejects(
      db.query("DELETE FROM agent_registry_audit WHERE id = $1", [auditId]),
      /immutable and append-only/i,
    );
    await db.query("ROLLBACK TO SAVEPOINT sp_audit_delete");
  });
});
