// F9 (task 1D, Blueprint 6.2 / 6.4): execute vs a concurrent budget release of the same reservation.
// Before the fix a release landing while the executor ran made the outcome transaction throw "reservation could not move":
// 500 INTERNAL_ERROR, the action left EXECUTING with a RELEASED reservation. The release must now be refused while an
// action bound to the reservation is EXECUTING or UNKNOWN (RESERVATION_IN_USE), so execute finishes cleanly.
import { createBudgetGuard } from "@seyvixa/budget";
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


const releaseNow = () => createBudgetGuard((fn) => fn(db)).release(reservationId);

describe("F9: execute vs release of the same reservation (purchase proposal)", () => {
  test("release while the executor is in flight is refused; execute finishes SUCCEEDED and commits the reservation", async () => {
    let released: Awaited<ReturnType<typeof releaseNow>> | undefined;
    const server = app({
      executors: {
        PROPOSE_PURCHASE: async () => {
          released = await releaseNow();
          return { outcome: "SUCCEEDED" };
        },
      },
    });
    const { actionId, ticket } = await propose(server);
    const response = await execute(server, asAgent(), { action_id: actionId, ticket });
    assert.deepEqual(released, { ok: false, code: "RESERVATION_IN_USE" });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal((await row(actionId)).status, "SUCCEEDED");
    assert.equal(await reservation(), "COMMITTED");
  });

  test("a FAILED executor still releases the reservation in the same transaction (execute's own release is not blocked)", async () => {
    const server = app({ executors: { PROPOSE_PURCHASE: async () => ({ outcome: "FAILED", error: "CONNECTOR_DOWN" }) } });
    const { actionId, ticket } = await propose(server);
    assert.equal((await execute(server, asAgent(), { action_id: actionId, ticket })).json().status, "FAILED");
    assert.equal(await reservation(), "RELEASED");
  });

  test("UNKNOWN keeps the reservation held and an outside release is refused too", async () => {
    const server = app({ executors: { PROPOSE_PURCHASE: async () => { throw new Error("boom"); } } });
    const { actionId, ticket } = await propose(server);
    assert.equal((await execute(server, asAgent(), { action_id: actionId, ticket })).json().status, "UNKNOWN");
    assert.deepEqual(await releaseNow(), { ok: false, code: "RESERVATION_IN_USE" });
    assert.equal(await reservation(), "RESERVED");
  });

  test("release BEFORE execute: execute is a clean 403 RESERVATION_MISSING, the executor never runs, the action stays APPROVED", async () => {
    let calls = 0;
    const server = app({ executors: { PROPOSE_PURCHASE: async () => { calls += 1; return { outcome: "SUCCEEDED" }; } } });
    const { actionId, ticket } = await propose(server);
    assert.deepEqual((await releaseNow()).ok, true);
    const response = await execute(server, asAgent(), { action_id: actionId, ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "RESERVATION_MISSING");
    assert.equal(calls, 0);
    assert.equal((await row(actionId)).status, "APPROVED");
  });

  test("a release with no executing action is unchanged (repeat is still a success)", async () => {
    assert.equal((await releaseNow()).ok, true);
    assert.equal((await releaseNow()).ok, true);
    assert.equal(await reservation(), "RELEASED");
  });
});

describe("F9: chain action bound to a reservation", () => {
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

  const seenSubmit: string[] = [];
  test("release while the chain executor is in flight is refused; the lock finishes SUCCEEDED and commits", async () => {
    let released: Awaited<ReturnType<typeof releaseNow>> | undefined;
    const server = app({
      executors: {
        ESCROW_LOCK: async () => {
          seenSubmit.push("submit");
          released = await releaseNow();
          return { outcome: "SUCCEEDED", externalRef: "c".repeat(64) };
        },
      },
    });
    const cookie = await ownerCookie(server);
    const { actionId, ticket, signedTx } = await approvedLock(server, cookie);
    await db.query("UPDATE actions SET reservation_id = $2 WHERE id = $1", [actionId, reservationId]);
    const response = await execute(server, { cookie }, { action_id: actionId, ticket, signed_tx: signedTx });
    assert.deepEqual(released, { ok: false, code: "RESERVATION_IN_USE" });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(await reservation(), "COMMITTED");
  });

  test("release BEFORE a chain execute: no submit happens, 403 RESERVATION_MISSING, the action stays APPROVED", async () => {
    seenSubmit.length = 0;
    const server = app({ executors: { ESCROW_LOCK: async () => { seenSubmit.push("submit"); return { outcome: "SUCCEEDED", externalRef: "c".repeat(64) }; } } });
    const cookie = await ownerCookie(server);
    const { actionId, ticket, signedTx } = await approvedLock(server, cookie);
    await db.query("UPDATE actions SET reservation_id = $2 WHERE id = $1", [actionId, reservationId]);
    assert.equal((await releaseNow()).ok, true);
    const response = await execute(server, { cookie }, { action_id: actionId, ticket, signed_tx: signedTx });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "RESERVATION_MISSING");
    assert.deepEqual(seenSubmit, []);
    assert.equal((await row(actionId)).status, "APPROVED");
  });
});
