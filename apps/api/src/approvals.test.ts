// T2.3 tests: POST /api/approvals (Blueprint 6.5, 7; D17, D37, D52). Real Postgres, each test in a rolled-back
// transaction. Signatures come from throwaway MeshWallets made fresh in each run (CIP-30 signData); the owner
// registers one through the T2.2 code, and the lock action comes from the real evaluate route.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { MeshWallet } from "@meshsdk/core";
import pg from "pg";
import { buildApp, type AppOptions } from "./app.ts";
import { approvalMessage } from "./approvals.ts";
import { createAgent } from "./agent-auth.ts";
import { validateTicket } from "./tickets.ts";
import { issueRegistrationChallenge, registerWallet } from "./wallet-registration.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const T0 = new Date("2026-11-30T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const ESCROW = { scriptAddress: "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg", amountTada: "5.000000" };
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";

type Signer = { address: string; sign: (message: string) => Promise<{ key: string; signature: string }> };
async function newSigner(): Promise<Signer> {
  const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
  await wallet.init();
  const address = (await wallet.getUsedAddresses())[0]!;
  return { address, sign: (message) => wallet.signData(message, address) };
}

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let otherOwnerId: string;
let procurementId: string;
let quoteId: string;
let a: Signer;
let b: Signer;
let clock: Date;

const insertId = async (sql: string, values: unknown[]): Promise<string> => (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  clock = T0;
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Owner', 'owner') RETURNING id", []);
  otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other', 'owner') RETURNING id", []);
  const supplierId = await insertId("INSERT INTO suppliers (name, payee_address) VALUES ('Supplier A', $1) RETURNING id", [PAYEE]);
  procurementId = await insertId("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Linen', 150000.00, 'OPEN') RETURNING id", [ownerId]);
  quoteId = await insertId(
    "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3) RETURNING id",
    [procurementId, supplierId, JSON.stringify({ item: "Cotton bed linen sets", quantity: 10, total_lkr: "70000.00" })],
  );
  a = await newSigner();
  b = await newSigner();
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

const app = (extra: Partial<AppOptions> = {}) =>
  buildApp({ db, ownerLogin: OWNER_LOGIN, ownerId, integrityKey: KEY, escrow: ESCROW, logger: false, now: () => clock, ...extra });
type Server = ReturnType<typeof app>;

const ownerCookie = async (server: Server): Promise<string> => {
  const response = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  assert.equal(response.statusCode, 200);
  return (response.headers["set-cookie"] as string).split(";")[0]!;
};

async function registerWith(signer: Signer): Promise<void> {
  const { message } = await issueRegistrationChallenge(db, ownerId, T0);
  const result = await registerWallet(db, { ownerId, address: signer.address, ...(await signer.sign(message)) }, T0);
  assert.equal(result.ok, true);
}

// A real ESCROW_LOCK evaluation by the owner session. Returns the stored action and the message to sign.
async function lockAction(server: Server, cookie: string) {
  const response = await server.inject({
    method: "POST",
    url: "/api/actions/evaluate",
    payload: { tool: "ESCROW_LOCK", resource: `budget/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quoteId } },
    headers: { cookie },
  });
  assert.equal(response.statusCode, 200);
  const actionId = response.json().action_id as string;
  const row = (await db.query("SELECT action_hash, canonical_payload FROM actions WHERE id = $1", [actionId])).rows[0]!;
  const payload = JSON.parse(row.canonical_payload as string) as { nonce: string; expiry: string };
  const message = approvalMessage({ action_hash: row.action_hash as string, nonce: payload.nonce, expires_at: payload.expiry });
  return { actionId, actionHash: row.action_hash as string, nonce: payload.nonce, expiry: payload.expiry, message };
}

const approve = (server: Server, cookie: string | undefined, body: object) =>
  server.inject({ method: "POST", url: "/api/approvals", payload: body, headers: cookie === undefined ? {} : { cookie } });
const status = async (id: string) => (await db.query("SELECT status FROM actions WHERE id = $1", [id])).rows[0]!.status as string;
const approvalCount = async () => (await db.query("SELECT count(*)::int AS n FROM approvals")).rows[0]!.n as number;

describe("POST /api/approvals", () => {
  test("a valid wallet signature approves the exact action and returns a ticket that validates", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await a.sign(lock.message)) });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.status, "APPROVED");
    assert.equal(body.action_hash, lock.actionHash);
    assert.equal(await status(lock.actionId), "APPROVED");

    const approval = (await db.query("SELECT action_hash, approver_id, nonce, used_at FROM approvals")).rows;
    assert.equal(approval.length, 1);
    assert.equal(approval[0]!.action_hash, lock.actionHash);
    assert.equal(approval[0]!.approver_id, ownerId);
    assert.equal(approval[0]!.nonce, lock.nonce);
    assert.equal(approval[0]!.used_at, null, "used_at is set by execute (T1.3), not here");

    const events = await db.query("SELECT 1 FROM policy_events WHERE action = 'APPROVAL_SUBMIT' AND action_id = $1", [lock.actionId]);
    assert.equal(events.rows.length, 1);
    const check = await validateTicket(db, { ticket: body.ticket, actionId: lock.actionId, caller: { kind: "owner", ownerId } }, clock);
    assert.equal(check.ok, true);
    const other = await validateTicket(db, { ticket: body.ticket, actionId: lock.actionId, caller: { kind: "owner", ownerId: otherOwnerId } }, clock);
    assert.equal(other.ok, false);
  });

  test("no session is 401, and an agent credential does not open the route", async () => {
    await registerWith(a);
    const server = app();
    const lock = await lockAction(server, await ownerCookie(server));
    const body = { action_id: lock.actionId, ...(await a.sign(lock.message)) };
    assert.equal((await approve(server, undefined, body)).statusCode, 401);
    const agent = await createAgent(db, { name: "Agent" });
    const viaAgent = await server.inject({ method: "POST", url: "/api/approvals", payload: body, headers: { authorization: `Bearer ${agent.token}` } });
    assert.equal(viaAgent.statusCode, 401);
    assert.equal(await status(lock.actionId), "PENDING_APPROVAL");
  });

  test("a signature from a key other than the registered owner key is rejected", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await b.sign(lock.message)) });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error, "INVALID_SIGNATURE");
    assert.equal(await status(lock.actionId), "PENDING_APPROVAL");
    assert.equal(await approvalCount(), 0);
  });

  test("a changed payload is rejected: other hash, other nonce, other expiry, other domain, plain text", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const wrong = [
      approvalMessage({ action_hash: "0".repeat(64), nonce: lock.nonce, expires_at: lock.expiry }),
      approvalMessage({ action_hash: lock.actionHash, nonce: "x".repeat(lock.nonce.length), expires_at: lock.expiry }),
      approvalMessage({ action_hash: lock.actionHash, nonce: lock.nonce, expires_at: "2099-01-01T00:00:00.000Z" }),
      lock.message.replace("seyvixa-approval-v1", "seyvixa-register-v1"),
      "hello",
    ];
    for (const text of wrong) {
      const response = await approve(server, cookie, { action_id: lock.actionId, ...(await a.sign(text)) });
      assert.equal(response.statusCode, 400, text);
      assert.equal(response.json().error, "INVALID_SIGNATURE");
    }
    assert.equal(await status(lock.actionId), "PENDING_APPROVAL");
    assert.equal(await approvalCount(), 0);
  });

  test("the signature for one action cannot approve another action", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const first = await lockAction(server, cookie);
    const second = await lockAction(server, cookie);
    const response = await approve(server, cookie, { action_id: second.actionId, ...(await a.sign(first.message)) });
    assert.equal(response.statusCode, 400);
    assert.equal(await status(second.actionId), "PENDING_APPROVAL");
  });

  test("a reused nonce is rejected and changes nothing", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    await db.query("INSERT INTO approvals (action_hash, approver_id, expires_at, nonce, signature) VALUES ('h', $1, $2, $3, 's')", [
      ownerId,
      new Date(lock.expiry),
      lock.nonce,
    ]);
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await a.sign(lock.message)) });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "NONCE_REUSED");
    assert.equal(await status(lock.actionId), "PENDING_APPROVAL");
    assert.equal(await approvalCount(), 1);
  });

  test("approving twice: the second call is refused and no second ticket is issued", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const body = { action_id: lock.actionId, ...(await a.sign(lock.message)) };
    const first = await approve(server, cookie, body);
    assert.equal(first.statusCode, 200);
    const second = await approve(server, cookie, body);
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error, "NOT_PENDING_APPROVAL");
    assert.ok(!second.body.includes("svt_"));
    assert.equal(await approvalCount(), 1);
  });

  test("an expired action cannot be approved", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const signed = await a.sign(lock.message);
    clock = new Date(new Date(lock.expiry).getTime() + 1000);
    const response = await approve(server, cookie, { action_id: lock.actionId, ...signed });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "APPROVAL_EXPIRED");
    assert.equal(await status(lock.actionId), "PENDING_APPROVAL");
  });

  test("an owner with no registered wallet cannot approve", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await a.sign(lock.message)) });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "WALLET_NOT_REGISTERED");
  });

  test("another owner's action and an unknown action are the same 404", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const foreign = await insertId(
      `INSERT INTO actions (procurement_id, owner_id, action_type, canonical_payload, action_hash, status, policy_version)
       VALUES ($1, $2, 'ESCROW_LOCK', '{}', $3, 'PENDING_APPROVAL', 'policy-v1') RETURNING id`,
      [procurementId, otherOwnerId, "a".repeat(64)],
    );
    const signed = await a.sign("x");
    for (const id of [foreign, "00000000-0000-4000-8000-000000000000"]) {
      const response = await approve(server, cookie, { action_id: id, ...signed });
      assert.equal(response.statusCode, 404);
    }
    assert.equal(await status(foreign), "PENDING_APPROVAL");
  });

  test("a release or refund action is not approved by a message signature", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const release = await insertId(
      `INSERT INTO actions (procurement_id, owner_id, action_type, canonical_payload, action_hash, status, policy_version)
       VALUES ($1, $2, 'ESCROW_RELEASE', '{}', $3, 'PENDING_APPROVAL', 'policy-v1') RETURNING id`,
      [procurementId, ownerId, "b".repeat(64)],
    );
    const response = await approve(server, cookie, { action_id: release, ...(await a.sign("x")) });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "WRONG_ACTION_TYPE");
    assert.equal(await status(release), "PENDING_APPROVAL");
  });

  test("the body is strict: owner, hash, nonce and expiry fields, bad ids and missing parts are 400", async () => {
    await registerWith(a);
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await lockAction(server, cookie);
    const signed = await a.sign(lock.message);
    const bodies = [
      { action_id: lock.actionId, ...signed, owner_id: ownerId },
      { action_id: lock.actionId, ...signed, action_hash: lock.actionHash },
      { action_id: lock.actionId, ...signed, nonce: lock.nonce },
      { action_id: lock.actionId, ...signed, expires_at: lock.expiry },
      { action_id: "nope", ...signed },
      { action_id: lock.actionId, signature: signed.signature },
      { action_id: lock.actionId, key: signed.key },
      {},
    ];
    for (const body of bodies) assert.equal((await approve(server, cookie, body)).statusCode, 400, JSON.stringify(Object.keys(body)));
    assert.equal(await status(lock.actionId), "PENDING_APPROVAL");
    assert.equal((await approve(server, cookie, { action_id: lock.actionId, signature: "zz", key: "zz" })).statusCode, 400);
  });
});
