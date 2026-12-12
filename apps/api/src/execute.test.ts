// T1.3a tests: POST /api/actions/execute (Blueprint 6.2; D2, D16, D17, D43, D50, D52). Real Postgres, each test in a
// rolled-back transaction (savepoints give the transition and outcome their own transaction). Actions and tickets come
// from the real evaluate and approvals routes. External calls are fakes: no real connector or chain call exists yet.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { MeshWallet } from "@meshsdk/core";
import pg from "pg";
import { createAgent } from "./agent-auth.ts";
import { ESCROW_SCRIPT_ADDRESS, signedLockTx } from "../test-support/chain-helpers.ts";
import { buildApp, type AppOptions } from "./app.ts";
import { approvalMessage } from "./approvals.ts";
import { savepointTransaction, type Executor } from "./execute.ts";
import { createGrant, revokeGrant } from "./grants.ts";
import { issueRegistrationChallenge, registerWallet } from "./wallet-registration.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const T0 = new Date("2026-11-30T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const SCOPES = ["supplier:search", "quote:read", "file:read", "proposal:prepare", "resource:suppliers/*", "resource:quotes/*"];
const ESCROW = { scriptAddress: ESCROW_SCRIPT_ADDRESS, amountTada: "5.000000" };
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let agentId: string;
let token: string;
let grantId: string;
let supplierId: string;
let procurementId: string;
let quoteId: string;
let reservationId: string;
let clock: Date;

const insertId = async (sql: string, values: unknown[]): Promise<string> => (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  clock = T0;
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Owner', 'owner') RETURNING id", []);
  const agent = await createAgent(db, { name: "Agent" });
  agentId = agent.id;
  token = agent.token;
  const grant = await createGrant(
    db,
    { ownerId, agentId, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
    KEY,
  );
  grantId = grant.id;
  supplierId = await insertId("INSERT INTO suppliers (name, payee_address) VALUES ('Supplier A', $1) RETURNING id", [PAYEE]);
  procurementId = await insertId("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Linen', 150000.00, 'OPEN') RETURNING id", [ownerId]);
  quoteId = await insertId(
    "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3) RETURNING id",
    [procurementId, supplierId, JSON.stringify({ item: "Cotton bed linen sets", quantity: 10 })],
  );
  reservationId = await insertId(
    "INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key) VALUES ($1, $2, 70000.00, 'RESERVED', 'k1') RETURNING id",
    [procurementId, agentId],
  );
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

const app = (extra: Partial<AppOptions> = {}) =>
  buildApp({
    db,
    ownerLogin: OWNER_LOGIN,
    ownerId,
    integrityKey: KEY,
    escrow: ESCROW,
    logger: false,
    now: () => clock,
    transaction: savepointTransaction(db),
    ...extra,
  });
type Server = ReturnType<typeof app>;

const ownerCookie = async (server: Server): Promise<string> => {
  const response = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  return (response.headers["set-cookie"] as string).split(";")[0]!;
};
const asAgent = (t = token) => ({ authorization: `Bearer ${t}` });

// A real PROPOSE_PURCHASE evaluation. Binds the reservation made in beforeEach (D47).
async function propose(server: Server) {
  const response = await server.inject({
    method: "POST",
    url: "/api/actions/evaluate",
    payload: {
      tool: "PROPOSE_PURCHASE",
      resource: `quotes/${supplierId}`,
      parameters: { procurement_id: procurementId, quote_id: quoteId, total_lkr: "70000.00" },
    },
    headers: asAgent(),
  });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.decision, "ALLOW");
  return { actionId: body.action_id as string, ticket: body.ticket as string };
}

const execute = (server: Server, headers: Record<string, string>, body: object) =>
  server.inject({ method: "POST", url: "/api/actions/execute", payload: body, headers });
const row = async (actionId: string) => (await db.query("SELECT * FROM actions WHERE id = $1", [actionId])).rows[0]!;
const reservation = async () => (await db.query("SELECT status FROM budget_reservations WHERE id = $1", [reservationId])).rows[0]!.status as string;
const events = async (actionId: string) =>
  (await db.query("SELECT action, reason_code FROM policy_events WHERE action_id = $1 AND action LIKE 'EXECUTE_%' ORDER BY action", [actionId])).rows;
const disableImmutability = () => db.query("ALTER TABLE actions DISABLE TRIGGER actions_immutable_fields_trg");

describe("execute a purchase proposal (agent)", () => {
  test("success: APPROVED to SUCCEEDED, the reservation is committed, two audit rows, idempotency key stored", async () => {
    const server = app();
    const { actionId, ticket } = await propose(server);
    const response = await execute(server, asAgent(), { action_id: actionId, ticket });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().status, "SUCCEEDED");
    const action = await row(actionId);
    assert.equal(action.status, "SUCCEEDED");
    assert.equal(action.idempotency_key, `exec-${actionId}`);
    assert.equal(await reservation(), "COMMITTED");
    assert.deepEqual(await events(actionId), [
      { action: "EXECUTE_OUTCOME", reason_code: "SUCCEEDED" },
      { action: "EXECUTE_START", reason_code: "ALLOW" },
    ]);
  });

  test("the ticket works once: the executor runs once and the second call is TICKET_USED", async () => {
    let calls = 0;
    const executor: Executor = async () => {
      calls += 1;
      return { outcome: "SUCCEEDED" };
    };
    const server = app({ executors: { PROPOSE_PURCHASE: executor } });
    const { actionId, ticket } = await propose(server);
    assert.equal((await execute(server, asAgent(), { action_id: actionId, ticket })).statusCode, 200);
    const again = await execute(server, asAgent(), { action_id: actionId, ticket });
    assert.equal(again.statusCode, 403);
    assert.equal(again.json().error, "TICKET_USED");
    assert.equal(calls, 1);
  });

  test("a wrong, forged or another action's ticket is TICKET_INVALID and nothing changes", async () => {
    const server = app();
    const first = await propose(server);
    await db.query("UPDATE budget_reservations SET status = 'RELEASED' WHERE id = $1", [reservationId]);
    const second = await propose(server);
    for (const ticket of ["svt_" + "A".repeat(43), "nope", first.ticket]) {
      const response = await execute(server, asAgent(), { action_id: second.actionId, ticket });
      assert.equal(response.statusCode, 403, ticket);
      assert.equal(response.json().error, "TICKET_INVALID");
    }
    assert.equal((await row(second.actionId)).status, "APPROVED");
    assert.equal((await execute(server, asAgent(), { action_id: "00000000-0000-4000-8000-000000000000", ticket: first.ticket })).json().error, "TICKET_INVALID");
  });

  test("an expired ticket is TICKET_EXPIRED", async () => {
    const server = app();
    const { actionId, ticket } = await propose(server);
    clock = new Date(T0.getTime() + 6 * 60 * 1000);
    const response = await execute(server, asAgent(), { action_id: actionId, ticket });
    assert.equal(response.json().error, "TICKET_EXPIRED");
    assert.equal((await row(actionId)).status, "APPROVED");
  });

  test("the owner session cannot use an agent's ticket", async () => {
    const server = app();
    const { actionId, ticket } = await propose(server);
    const response = await execute(server, { cookie: await ownerCookie(server) }, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "TICKET_INVALID");
    assert.equal((await row(actionId)).status, "APPROVED");
  });

  test("no credential, a wrong credential and a bad body", async () => {
    const server = app();
    const { actionId, ticket } = await propose(server);
    assert.equal((await execute(server, {}, { action_id: actionId, ticket })).statusCode, 401);
    assert.equal((await execute(server, asAgent("sva_" + "A".repeat(43)), { action_id: actionId, ticket })).statusCode, 401);
    for (const body of [
      { action_id: actionId, ticket, owner_id: ownerId },
      { action_id: actionId, ticket, action_hash: "a".repeat(64) },
      { action_id: actionId, ticket, payload: "{}" },
      { action_id: "nope", ticket },
      { action_id: actionId },
      {},
    ]) {
      assert.equal((await execute(server, asAgent(), body)).statusCode, 400, JSON.stringify(Object.keys(body)));
    }
    assert.equal((await row(actionId)).status, "APPROVED");
  });

  test("an ALLOW at evaluation is not trusted: a revoked grant, a suspended agent and a stale policy version are refused", async () => {
    const server = app();
    const a = await propose(server);
    await revokeGrant(db, { grantId, ownerId }, KEY, T0);
    const revoked = await execute(server, asAgent(), { action_id: a.actionId, ticket: a.ticket });
    assert.equal(revoked.statusCode, 403);
    assert.equal(revoked.json().error, "GRANT_REVOKED");
    assert.equal((await row(a.actionId)).status, "APPROVED");

    await db.query("UPDATE agents SET status = 'SUSPENDED' WHERE id = $1", [agentId]);
    const suspended = await execute(server, asAgent(), { action_id: a.actionId, ticket: a.ticket });
    assert.equal(suspended.json().error, "AGENT_INACTIVE");
    assert.equal((await row(a.actionId)).status, "APPROVED");
  });

  test("G1: an expired grant of the procurement's owner next to a live grant of another owner is refused at execute with OWNER_MISMATCH", async () => {
    const otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other Owner', 'owner') RETURNING id", []);
    // Replace the default long-lived grant with a short-lived grant that expires after 60s (before the 5m ticket TTL).
    await db.query("DELETE FROM agent_grants WHERE id = $1", [grantId]);
    await createGrant(
      db,
      { ownerId, agentId, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date(T0.getTime() + 60_000), issuer: "seyvixa-seed" },
      KEY,
    );
    const evalServer = app();
    const a = await propose(evalServer);

    // Another owner grants the same agent a live grant before execution time.
    await createGrant(
      db,
      { ownerId: otherOwnerId, agentId, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );
    let ran = 0;
    const execServer = app({
      now: () => new Date(T0.getTime() + 120_000),
      executors: { PROPOSE_PURCHASE: async () => { ran += 1; return { outcome: "SUCCEEDED" }; } },
    });
    const res = await execute(execServer, asAgent(), { action_id: a.actionId, ticket: a.ticket });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error, "OWNER_MISMATCH");
    assert.equal(ran, 0);
    assert.equal((await row(a.actionId)).status, "APPROVED");
  });

  test("G1: a tampered grant of the procurement's owner next to a live grant of another owner is refused at execute with GRANT_INTEGRITY_FAILED", async () => {
    const otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other Owner', 'owner') RETURNING id", []);
    let ran = 0;
    const server = app({
      executors: { PROPOSE_PURCHASE: async () => { ran += 1; return { outcome: "SUCCEEDED" }; } },
    });
    const a = await propose(server);

    await createGrant(
      db,
      { ownerId: otherOwnerId, agentId, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );
    await db.query("UPDATE agent_grants SET spend_limit = '999999.00' WHERE id = $1", [grantId]);

    const res = await execute(server, asAgent(), { action_id: a.actionId, ticket: a.ticket });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error, "GRANT_INTEGRITY_FAILED");
    assert.equal(ran, 0);
    assert.equal((await row(a.actionId)).status, "APPROVED");
  });

  test("a stale policy version and a payload that no longer matches its hash are refused", async () => {
    const server = app();
    const a = await propose(server);
    await disableImmutability();
    await db.query("UPDATE actions SET policy_version = 'policy-v0' WHERE id = $1", [a.actionId]);
    // The ticket binding includes the policy version, so the old ticket no longer matches that row.
    assert.equal((await execute(server, asAgent(), { action_id: a.actionId, ticket: a.ticket })).json().error, "TICKET_INVALID");

    await db.query("UPDATE budget_reservations SET status = 'RELEASED' WHERE id = $1", [reservationId]);
    const b = await propose(server);
    await db.query("UPDATE actions SET canonical_payload = replace(canonical_payload, '70000.00', '1.00') WHERE id = $1", [b.actionId]);
    assert.equal((await execute(server, asAgent(), { action_id: b.actionId, ticket: b.ticket })).json().error, "PAYLOAD_HASH_MISMATCH");
    assert.equal((await row(b.actionId)).status, "APPROVED");
  });

  test("the reservation is revalidated: released, a different amount, or none bound", async () => {
    const server = app();
    const a = await propose(server);
    await db.query("UPDATE budget_reservations SET status = 'RELEASED' WHERE id = $1", [reservationId]);
    assert.equal((await execute(server, asAgent(), { action_id: a.actionId, ticket: a.ticket })).json().error, "RESERVATION_MISSING");

    await db.query("UPDATE budget_reservations SET status = 'RESERVED', amount = 60000.00 WHERE id = $1", [reservationId]);
    assert.equal((await execute(server, asAgent(), { action_id: a.actionId, ticket: a.ticket })).json().error, "RESERVATION_MISSING");

    await db.query("UPDATE budget_reservations SET status = 'RELEASED' WHERE id = $1", [reservationId]);
    const unbound = await propose(server);
    assert.equal((await row(unbound.actionId)).reservation_id, null);
    assert.equal((await execute(server, asAgent(), { action_id: unbound.actionId, ticket: unbound.ticket })).json().error, "RESERVATION_MISSING");
    assert.equal((await row(a.actionId)).status, "APPROVED");
  });

  test("FAILED releases the reservation; an executor that throws gives UNKNOWN and keeps it held", async () => {
    const failing = app({ executors: { PROPOSE_PURCHASE: async () => ({ outcome: "FAILED", error: "NOTHING_HAPPENED" }) } });
    const a = await propose(failing);
    const failed = await execute(failing, asAgent(), { action_id: a.actionId, ticket: a.ticket });
    assert.equal(failed.json().status, "FAILED");
    assert.equal((await row(a.actionId)).last_error, "NOTHING_HAPPENED");
    assert.equal(await reservation(), "RELEASED");

    await db.query("UPDATE budget_reservations SET status = 'RESERVED' WHERE id = $1", [reservationId]);
    await db.query("UPDATE budget_reservations SET idempotency_key = 'k1b' WHERE id = $1", [reservationId]);
    const throwing = app({
      executors: {
        PROPOSE_PURCHASE: async () => {
          throw new Error("secret detail that must not be stored");
        },
      },
    });
    const b = await propose(throwing);
    // The first action still claims the reservation; use a fresh one for the second.
    assert.equal((await row(b.actionId)).reservation_id, null);
    const fresh = await insertId(
      "INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key) VALUES ($1, $2, 70000.00, 'RESERVED', 'k2') RETURNING id",
      [procurementId, agentId],
    );
    const c = await propose(throwing);
    assert.equal((await row(c.actionId)).reservation_id, fresh);
    const unknown = await execute(throwing, asAgent(), { action_id: c.actionId, ticket: c.ticket });
    assert.equal(unknown.json().status, "UNKNOWN");
    const action = await row(c.actionId);
    assert.equal(action.status, "UNKNOWN");
    assert.equal(action.last_error, "EXECUTOR_RESULT_UNKNOWN");
    assert.equal((await db.query("SELECT status FROM budget_reservations WHERE id = $1", [fresh])).rows[0]!.status, "RESERVED");
    // Not executable again until reconciliation (T1.3c).
    assert.equal((await execute(throwing, asAgent(), { action_id: c.actionId, ticket: c.ticket })).json().error, "TICKET_USED");
  });

  test("without a transaction option the route answers a clear 503 (was a generic 500) and changes nothing", async () => {
    const server = app({ transaction: undefined });
    const { actionId, ticket } = await propose(server);
    const unconfigured = await execute(server, asAgent(), { action_id: actionId, ticket });
    assert.equal(unconfigured.statusCode, 503);
    assert.equal(unconfigured.json().error, "EXECUTE_UNAVAILABLE");
    assert.equal((await row(actionId)).status, "APPROVED");
  });
});

describe("execute an escrow lock (owner)", () => {
  async function approvedLock(server: Server, cookie: string) {
    const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
    await wallet.init();
    const address = (await wallet.getUsedAddresses())[0]!;
    const { message } = await issueRegistrationChallenge(db, ownerId, T0);
    assert.equal((await registerWallet(db, { ownerId, address, ...(await wallet.signData(message, address)) }, T0)).ok, true);
    const evaluated = await server.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      payload: { tool: "ESCROW_LOCK", resource: `budget/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quoteId } },
      headers: { cookie },
    });
    const actionId = evaluated.json().action_id as string;
    const stored = await row(actionId);
    const payload = JSON.parse(stored.canonical_payload as string) as { nonce: string; expiry: string };
    const signed = await wallet.signData(approvalMessage({ action_hash: stored.action_hash as string, nonce: payload.nonce, expires_at: payload.expiry }), address);
    const approved = await server.inject({ method: "POST", url: "/api/approvals", payload: { action_id: actionId, ...signed }, headers: { cookie } });
    assert.equal(approved.statusCode, 200);
    // T2.4: execute checks the owner's signed transaction against the stored action before it does anything.
    const signedTx = await signedLockTx(db, wallet, address, actionId, T0.getTime());
    return { actionId, ticket: approved.json().ticket as string, signedTx };
  }
  const lockExecutor: Executor = async () => ({ outcome: "SUCCEEDED", externalRef: "c".repeat(64) });

  test("no executor yet: refused as not executable and nothing changes (the approval stays unused)", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const { actionId, ticket } = await approvedLock(server, cookie);
    const response = await execute(server, { cookie }, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "ACTION_NOT_EXECUTABLE");
    assert.equal((await row(actionId)).status, "APPROVED");
    assert.equal((await db.query("SELECT used_at FROM approvals")).rows[0]!.used_at, null);
  });

  test("with an executor: SUCCEEDED, the approval is marked used and bound, the reference is stored, replay is refused", async () => {
    const server = app({ executors: { ESCROW_LOCK: lockExecutor } });
    const cookie = await ownerCookie(server);
    const { actionId, ticket, signedTx } = await approvedLock(server, cookie);
    const response = await execute(server, { cookie }, { action_id: actionId, ticket, signed_tx: signedTx });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().status, "SUCCEEDED");
    const action = await row(actionId);
    assert.equal(action.external_ref, "c".repeat(64));
    assert.notEqual((await db.query("SELECT used_at FROM approvals")).rows[0]!.used_at, null);
    assert.equal((await execute(server, { cookie }, { action_id: actionId, ticket })).json().error, "TICKET_USED");
  });

  test("a used, expired or missing approval is refused and changes nothing", async () => {
    const server = app({ executors: { ESCROW_LOCK: lockExecutor } });
    const cookie = await ownerCookie(server);
    const { actionId, ticket } = await approvedLock(server, cookie);

    await db.query("UPDATE approvals SET used_at = now()");
    assert.equal((await execute(server, { cookie }, { action_id: actionId, ticket })).json().error, "APPROVAL_USED");
    await db.query("UPDATE approvals SET used_at = NULL, expires_at = $1", [new Date(T0.getTime() - 1000)]);
    assert.equal((await execute(server, { cookie }, { action_id: actionId, ticket })).json().error, "APPROVAL_EXPIRED");
    await db.query("DELETE FROM approvals");
    assert.equal((await execute(server, { cookie }, { action_id: actionId, ticket })).json().error, "APPROVAL_INVALID");
    assert.equal((await row(actionId)).status, "APPROVED");
  });

  test("a lock that was evaluated but never approved cannot be executed", async () => {
    const server = app({ executors: { ESCROW_LOCK: lockExecutor } });
    const cookie = await ownerCookie(server);
    const evaluated = await server.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      payload: { tool: "ESCROW_LOCK", resource: `budget/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quoteId } },
      headers: { cookie },
    });
    const response = await execute(server, { cookie }, { action_id: evaluated.json().action_id, ticket: "svt_" + "A".repeat(43) });
    assert.equal(response.json().error, "TICKET_INVALID");
    assert.equal((await row(evaluated.json().action_id)).status, "PENDING_APPROVAL");
  });
});
