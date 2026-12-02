// T1.3b, T2.4, T1.3c tests: real executors, pre-submit inspection and reconciliation for ESCROW_LOCK, ESCROW_RELEASE
// and ESCROW_REFUND (Blueprint 6.2, 6.7; D4, D46, D47, D50). Real Postgres, each test in a rolled-back transaction.
// Real unsigned transactions come from the T7.3 and T7.4 builders and are signed by a throwaway wallet. The only fake
// is the chain edge (FakeChain): no live submit happens. Actions and tickets come from the real evaluate and
// approvals routes.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { SLOT_CONFIG_NETWORK, cst, unixTimeToEnclosingSlot, type MeshWallet } from "@meshsdk/core";
import pg from "pg";
import { createAgent } from "./agent-auth.ts";
import { buildApp, type AppOptions } from "./app.ts";
import { approvalMessage } from "./approvals.ts";
import { reconcileAction, reconcileOpenActions, RECONCILE_WINDOW_MS } from "./chain-actions.ts";
import {
  ESCROW_SCRIPT_ADDRESS,
  FakeChain,
  mutateAndSign,
  newWallet,
  scriptUtxoOf,
  signedLockTx,
  signedSettlementTx,
  txIdOf,
  withoutWitnesses,
} from "../test-support/chain-helpers.ts";
import { savepointTransaction } from "./execute.ts";
import { createGrant } from "./grants.ts";
import { issueRegistrationChallenge, registerWallet } from "./wallet-registration.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const T0 = new Date("2026-11-30T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const SCOPES = ["supplier:search", "quote:read", "file:read", "proposal:prepare", "resource:suppliers/*", "resource:quotes/*"];
const ESCROW = { scriptAddress: ESCROW_SCRIPT_ADDRESS, amountTada: "5.000000" };
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const AFTER_DEADLINE_MS = T0.getTime() + 8 * 24 * 60 * 60 * 1000;

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let agentId: string;
let token: string;
let supplierId: string;
let procurementId: string;
let quoteId: string;
let reservationId: string;
let clock: Date;
let chain: FakeChain;

const insertId = async (sql: string, values: unknown[]): Promise<string> => (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  clock = T0;
  chain = new FakeChain();
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Owner', 'owner') RETURNING id", []);
  const agent = await createAgent(db, { name: "Agent" });
  agentId = agent.id;
  token = agent.token;
  await createGrant(
    db,
    { ownerId, agentId, scopes: SCOPES, spendLimit: "120000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
    KEY,
  );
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
    chain,
    ...extra,
  });
type Server = ReturnType<typeof app>;

const ownerCookie = async (server: Server): Promise<string> => {
  const response = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  return (response.headers["set-cookie"] as string).split(";")[0]!;
};
const execute = (server: Server, cookie: string, body: object) =>
  server.inject({ method: "POST", url: "/api/actions/execute", payload: body, headers: { cookie } });
const row = async (actionId: string) => (await db.query("SELECT * FROM actions WHERE id = $1", [actionId])).rows[0]!;
const chainRows = async () => (await db.query("SELECT * FROM chain_transactions ORDER BY kind")).rows;
const approvalUsed = async () => (await db.query("SELECT used_at FROM approvals")).rows[0]!.used_at as Date | null;
const reservationStatus = async () => (await db.query("SELECT status FROM budget_reservations WHERE id = $1", [reservationId])).rows[0]!.status as string;

type Lock = { actionId: string; ticket: string; signedTx: string; txId: string; wallet: MeshWallet; address: string };

// A registered owner wallet, an evaluated and approved ESCROW_LOCK, and the owner-signed transaction for it.
async function approvedLock(server: Server, cookie: string): Promise<Lock> {
  const { wallet, address } = await newWallet();
  const { message } = await issueRegistrationChallenge(db, ownerId, T0);
  assert.equal((await registerWallet(db, { ownerId, address, ...(await wallet.signData(message, address)) }, T0)).ok, true);
  const evaluated = await server.inject({
    method: "POST",
    url: "/api/actions/evaluate",
    payload: { tool: "ESCROW_LOCK", resource: `budget/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quoteId } },
    headers: { cookie },
  });
  assert.equal(evaluated.statusCode, 200);
  const actionId = evaluated.json().action_id as string;
  const stored = await row(actionId);
  const payload = JSON.parse(stored.canonical_payload as string) as { nonce: string; expiry: string };
  const signed = await wallet.signData(approvalMessage({ action_hash: stored.action_hash as string, nonce: payload.nonce, expires_at: payload.expiry }), address);
  const approved = await server.inject({ method: "POST", url: "/api/approvals", payload: { action_id: actionId, ...signed }, headers: { cookie } });
  assert.equal(approved.statusCode, 200);
  const signedTx = await signedLockTx(db, wallet, address, actionId, T0.getTime());
  return { actionId, ticket: approved.json().ticket as string, signedTx, txId: txIdOf(signedTx), wallet, address };
}

// Executes the lock and lets the fake chain confirm it, so release and refund become possible.
async function confirmedLock(server: Server, cookie: string): Promise<Lock> {
  const lock = await approvedLock(server, cookie);
  const submitted = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
  assert.equal(submitted.json().status, "UNKNOWN");
  chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
  const retried = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
  assert.equal(retried.json().status, "SUCCEEDED");
  return lock;
}

// An evaluated release or refund of a lock (owner caller, D46) with its ticket.
async function settlementAction(server: Server, cookie: string, tool: "ESCROW_RELEASE" | "ESCROW_REFUND", lockId: string) {
  const evaluated = await server.inject({
    method: "POST",
    url: "/api/actions/evaluate",
    payload: { tool, resource: `budget/${procurementId}`, parameters: { action_id: lockId } },
    headers: { cookie },
  });
  assert.equal(evaluated.statusCode, 200, evaluated.body);
  assert.equal(evaluated.json().decision, "APPROVAL_REQUIRED");
  return { actionId: evaluated.json().action_id as string };
}

describe("T1.3b ESCROW_LOCK executor", () => {
  test("a valid signed lock is submitted once; its transaction id is stored before submission; the result is UNKNOWN until confirmed", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    let seenBeforeSubmit: { external_ref: string | null; status: string } | undefined;
    chain.onSubmit = async () => {
      const stored = await row(lock.actionId);
      const trace = (await chainRows())[0];
      seenBeforeSubmit = { external_ref: stored.external_ref as string | null, status: trace?.status as string };
    };
    const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().status, "UNKNOWN");
    assert.equal(response.json().external_ref, lock.txId);
    assert.deepEqual(chain.submitted, [lock.signedTx]);
    assert.deepEqual(seenBeforeSubmit, { external_ref: lock.txId, status: "SUBMITTING" });
    const action = await row(lock.actionId);
    assert.equal(action.status, "UNKNOWN");
    assert.equal(action.last_error, "AWAITING_CONFIRMATION");
    const traces = await chainRows();
    assert.equal(traces.length, 1);
    assert.equal(traces[0]!.status, "SUBMITTED");
    assert.equal(traces[0]!.kind, "ESCROW_LOCK");
    assert.match(traces[0]!.escrow_utxo_ref as string, new RegExp(`^${lock.txId}#[0-9]+$`));
    assert.match(traces[0]!.action_commitment as string, /^[0-9a-f]{64}$/);
    assert.notEqual(await approvalUsed(), null);
  });

  test("a transaction that does not match the stored action is TX_MISMATCH: nothing is submitted, nothing changes, the ticket still works", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const wrongAmount = await mutateAndSign(lock.signedTx, lock.wallet, (body) => {
      const outputs = body.outputs();
      const at = outputs.findIndex((out) => out.address().toBech32() === ESCROW_SCRIPT_ADDRESS);
      const original = outputs[at]!;
      const replacement = new cst.TransactionOutput(original.address(), new cst.Value(5_000_001n));
      replacement.setDatum(original.datum()!);
      outputs[at] = replacement;
      body.setOutputs(outputs);
    });
    const bad: Record<string, string | undefined> = {
      "no transaction": undefined,
      "not hex": "zz-not-a-transaction",
      "wrong amount": wrongAmount,
      "no witness": withoutWitnesses(lock.signedTx),
    };
    for (const [name, signedTx] of Object.entries(bad)) {
      const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, ...(signedTx === undefined ? {} : { signed_tx: signedTx }) });
      assert.equal(response.statusCode, 403, name);
      assert.equal(response.json().error, "TX_MISMATCH", name);
    }
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(lock.actionId)).status, "APPROVED");
    assert.equal(await approvalUsed(), null);
    assert.equal((await chainRows()).length, 0);
    // The refusals did not spend the ticket: the real transaction still goes through.
    const ok = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(ok.json().status, "UNKNOWN");
  });

  test("a transaction signed by a key other than the registered owner key is TX_MISMATCH", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const other = await newWallet();
    const forged = await mutateAndSign(lock.signedTx, other.wallet, () => {});
    const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: forged });
    assert.equal(response.json().error, "TX_MISMATCH");
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(lock.actionId)).status, "APPROVED");
  });

  test("without a chain option escrow actions are not executable even with a signed transaction", async () => {
    const server = app({ chain: undefined });
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "ACTION_NOT_EXECUTABLE");
    assert.equal((await row(lock.actionId)).status, "APPROVED");
  });
});

describe("P0-6 interrupted execution and idempotent retry", () => {
  test("a submit that throws leaves UNKNOWN; a retry resubmits the identical transaction and builds no second one", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("socket hang up");
    const first = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(first.json().status, "UNKNOWN");
    assert.equal((await row(lock.actionId)).last_error, "EXECUTOR_RESULT_UNKNOWN");
    assert.equal((await row(lock.actionId)).external_ref, lock.txId);

    // Retry: the chain has never seen it and the window is open, so the same transaction is submitted again.
    chain.submitError = null;
    chain.status = { status: "not_found" };
    const retry = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().action_id, lock.actionId);
    assert.equal(retry.json().external_ref, lock.txId);
    assert.equal(retry.json().status, "UNKNOWN");
    assert.deepEqual(chain.submitted, [lock.signedTx, lock.signedTx]);
    assert.equal((await chainRows()).length, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM actions WHERE procurement_id = $1", [procurementId])).rows[0]!.n, 1);
  });

  test("a retry with a different transaction is TX_MISMATCH and submits nothing", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("timeout");
    await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    chain.submitted = [];
    const other = await mutateAndSign(lock.signedTx, lock.wallet, (body) => body.setFee(body.fee() + 1n));
    const retry = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: other });
    assert.equal(retry.json().error, "TX_MISMATCH");
    assert.deepEqual(chain.submitted, []);
  });

  test("a retry by another owner gets TICKET_INVALID, not the status", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("timeout");
    await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    const otherOwner = await insertId("INSERT INTO users (name, role) VALUES ('Other', 'owner') RETURNING id", []);
    const other = app({ ownerId: otherOwner });
    const otherCookie = await ownerCookie(other);
    const retry = await execute(other, otherCookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(retry.json().error, "TICKET_INVALID");
  });
});

describe("T1.3c reconciliation", () => {
  async function unknownLock() {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const first = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(first.json().status, "UNKNOWN");
    return { server, cookie, lock };
  }
  const deps = () => ({ transaction: savepointTransaction(db), chain });

  test("found but not yet deep enough: stays UNKNOWN", async () => {
    const { lock } = await unknownLock();
    chain.status = { status: "found", confirmations: 1, blockHeight: 10 };
    const result = await reconcileAction(deps(), { actionId: lock.actionId }, clock);
    assert.deepEqual(result, { ok: true, actionId: lock.actionId, status: "UNKNOWN", externalRef: lock.txId });
    assert.equal((await chainRows())[0]!.status, "SUBMITTED");
  });

  test("confirmed: SUCCEEDED, the trace is CONFIRMED, and the procurement's purchase reservation is committed (D47)", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    // A purchase proposal bound to the held reservation, as evaluate does (D47).
    const proposed = await server.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      payload: { tool: "PROPOSE_PURCHASE", resource: `quotes/${supplierId}`, parameters: { procurement_id: procurementId, quote_id: quoteId, total_lkr: "70000.00" } },
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(proposed.statusCode, 200);
    const lock = await approvedLock(server, cookie);
    await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(await reservationStatus(), "RESERVED");
    chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
    const result = await reconcileAction(deps(), { actionId: lock.actionId }, clock);
    assert.equal(result.ok && result.status, "SUCCEEDED");
    assert.equal((await row(lock.actionId)).status, "SUCCEEDED");
    assert.equal((await chainRows())[0]!.status, "CONFIRMED");
    assert.equal(await reservationStatus(), "COMMITTED");
  });

  test("a terminal reconciliation stamps updated_at; an UNKNOWN one leaves it, so the not-found window still counts from the submit", async () => {
    const { lock } = await unknownLock();
    const submittedAt = (await row(lock.actionId)).updated_at as Date;
    chain.status = { status: "found", confirmations: 1, blockHeight: 10 };
    await reconcileAction(deps(), { actionId: lock.actionId }, new Date(clock.getTime() + 60_000));
    assert.equal(((await row(lock.actionId)).updated_at as Date).getTime(), submittedAt.getTime());
    const decidedAt = new Date(clock.getTime() + 5 * 60_000);
    chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
    await reconcileAction(deps(), { actionId: lock.actionId }, decidedAt);
    assert.equal(((await row(lock.actionId)).updated_at as Date).getTime(), decidedAt.getTime());
  });

  test("not found with the window open: the identical transaction is resubmitted; not found after the window: FAILED", async () => {
    const { lock } = await unknownLock();
    chain.status = { status: "not_found" };
    const open = await reconcileAction(deps(), { actionId: lock.actionId, signedTx: lock.signedTx }, new Date(clock.getTime() + 60_000));
    assert.equal(open.ok && open.status, "UNKNOWN");
    assert.equal(chain.submitted.length, 2);
    const closed = await reconcileAction(deps(), { actionId: lock.actionId }, new Date(clock.getTime() + RECONCILE_WINDOW_MS + 1));
    assert.equal(closed.ok && closed.status, "FAILED");
    assert.equal((await row(lock.actionId)).status, "FAILED");
    assert.equal((await row(lock.actionId)).last_error, "NOT_FOUND_AFTER_WINDOW");
    assert.equal((await chainRows())[0]!.status, "FAILED");
  });

  test("a status read error changes nothing", async () => {
    const { lock } = await unknownLock();
    chain.status = { status: "error", reason: "api_unreachable" };
    const result = await reconcileAction(deps(), { actionId: lock.actionId }, clock);
    assert.deepEqual(result, { ok: false, code: "INTERNAL_ERROR" });
    assert.equal((await row(lock.actionId)).status, "UNKNOWN");
  });

  test("start-up sweep: an action left EXECUTING by a crash is decided from the chain", async () => {
    const { lock } = await unknownLock();
    await db.query("UPDATE actions SET status = 'EXECUTING' WHERE id = $1", [lock.actionId]);
    chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
    assert.deepEqual(await reconcileOpenActions(deps(), clock), { checked: 1, decided: 1 });
    assert.equal((await row(lock.actionId)).status, "SUCCEEDED");
    assert.deepEqual(await reconcileOpenActions(deps(), clock), { checked: 0, decided: 0 });
  });

  test("a second reconciliation of a decided action changes nothing and writes no second outcome", async () => {
    const { lock } = await unknownLock();
    chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
    await reconcileAction(deps(), { actionId: lock.actionId }, clock);
    const again = await reconcileAction(deps(), { actionId: lock.actionId }, clock);
    assert.deepEqual(again, { ok: false, code: "ACTION_NOT_EXECUTABLE" });
    const events = await db.query("SELECT count(*)::int AS n FROM policy_events WHERE action_id = $1 AND action = 'EXECUTE_OUTCOME' AND reason_code = 'SUCCEEDED'", [lock.actionId]);
    assert.equal(events.rows[0]!.n, 1);
  });
});

describe("release and refund", () => {
  test("after a confirmed lock, a signed release is submitted and confirmed; the lock's output is the one spent", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await confirmedLock(server, cookie);
    const trace = (await chainRows())[0]!;
    const release = await settlementAction(server, cookie, "ESCROW_RELEASE", lock.actionId);
    const signed = await signedSettlementTx("ESCROW_RELEASE", db, lock.wallet, lock.address, release.actionId, scriptUtxoOf(lock.signedTx, trace.escrow_utxo_ref as string), T0.getTime());
    chain.submitted = [];
    chain.status = { status: "not_found" };
    const response = await execute(server, cookie, { action_id: release.actionId, signed_tx: signed });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().status, "UNKNOWN");
    assert.deepEqual(chain.submitted, [signed]);
    chain.status = { status: "confirmed", confirmations: 3, blockHeight: 12 };
    const confirmed = await execute(server, cookie, { action_id: release.actionId, signed_tx: signed });
    assert.equal(confirmed.json().status, "SUCCEEDED");
    assert.equal((await chainRows()).filter((r) => r.kind === "ESCROW_RELEASE").length, 1);
  });

  test("a release before the lock succeeded is refused", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await confirmedLock(server, cookie);
    const trace = (await chainRows())[0]!;
    const release = await settlementAction(server, cookie, "ESCROW_RELEASE", lock.actionId);
    const signed = await signedSettlementTx("ESCROW_RELEASE", db, lock.wallet, lock.address, release.actionId, scriptUtxoOf(lock.signedTx, trace.escrow_utxo_ref as string), T0.getTime());
    await db.query("UPDATE actions SET status = 'UNKNOWN' WHERE id = $1", [lock.actionId]);
    chain.submitted = [];
    const response = await execute(server, cookie, { action_id: release.actionId, signed_tx: signed });
    assert.equal(response.json().error, "TX_MISMATCH");
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(release.actionId)).status, "PENDING_APPROVAL");
  });

  test("a refund after a release started is refused (one settlement per lock)", async () => {
    const server = app();
    let cookie = await ownerCookie(server);
    const lock = await confirmedLock(server, cookie);
    const trace = (await chainRows())[0]!;
    const utxo = scriptUtxoOf(lock.signedTx, trace.escrow_utxo_ref as string);
    const release = await settlementAction(server, cookie, "ESCROW_RELEASE", lock.actionId);
    const refund = await settlementAction(server, cookie, "ESCROW_REFUND", lock.actionId);
    const signedRelease = await signedSettlementTx("ESCROW_RELEASE", db, lock.wallet, lock.address, release.actionId, utxo, AFTER_DEADLINE_MS);
    const signedRefund = await signedSettlementTx("ESCROW_REFUND", db, lock.wallet, lock.address, refund.actionId, utxo, AFTER_DEADLINE_MS);
    chain.status = { status: "not_found" };
    clock = new Date(AFTER_DEADLINE_MS);
    cookie = await ownerCookie(server); // the session of the earlier time has expired
    assert.equal((await execute(server, cookie, { action_id: release.actionId, signed_tx: signedRelease })).json().status, "UNKNOWN");
    chain.submitted = [];
    const response = await execute(server, cookie, { action_id: refund.actionId, signed_tx: signedRefund });
    assert.equal(response.json().error, "TX_MISMATCH");
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(refund.actionId)).status, "PENDING_APPROVAL");
  });

  test("a refund of a confirmed lock is submitted", async () => {
    const server = app();
    let cookie = await ownerCookie(server);
    const lock = await confirmedLock(server, cookie);
    const trace = (await chainRows())[0]!;
    const refund = await settlementAction(server, cookie, "ESCROW_REFUND", lock.actionId);
    const signed = await signedSettlementTx("ESCROW_REFUND", db, lock.wallet, lock.address, refund.actionId, scriptUtxoOf(lock.signedTx, trace.escrow_utxo_ref as string), AFTER_DEADLINE_MS);
    clock = new Date(AFTER_DEADLINE_MS);
    cookie = await ownerCookie(server); // the session of the earlier time has expired
    chain.submitted = [];
    chain.status = { status: "not_found" };
    const response = await execute(server, cookie, { action_id: refund.actionId, signed_tx: signed });
    assert.equal(response.json().status, "UNKNOWN", response.body);
    assert.deepEqual(chain.submitted, [signed]);
  });
});

describe("review fixes (PR #79)", () => {
  test("a transaction id that is already recorded rolls the whole transition back (nothing is left EXECUTING)", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    await db.query(
      "INSERT INTO chain_transactions (chain, network, kind, tx_hash, status) VALUES ('cardano', 'preprod', 'ESCROW_LOCK', $1, 'SUBMITTED')",
      [lock.txId],
    );
    const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(response.statusCode, 500);
    const action = await row(lock.actionId);
    assert.equal(action.status, "APPROVED");
    assert.equal(action.external_ref, null);
    assert.equal(await approvalUsed(), null);
    assert.deepEqual(chain.submitted, []);
  });

  // DV4, Blueprint 6.2 and 6.7: stale wallet transactions must not consume an approval or enter UNKNOWN.
  test("a transaction with missing, elapsed, or excessive expiry is TX_MISMATCH", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const noTtl = await mutateAndSign(lock.signedTx, lock.wallet, (body) => body.setTtl(undefined));
    const lateTtl = await mutateAndSign(lock.signedTx, lock.wallet, (body) =>
      body.setTtl(unixTimeToEnclosingSlot(T0.getTime() + 5 * 60 * 60 * 1000, SLOT_CONFIG_NETWORK.preprod) as never),
    );
    const expiredTtl = await mutateAndSign(lock.signedTx, lock.wallet, (body) =>
      body.setTtl(unixTimeToEnclosingSlot(T0.getTime() - 1000, SLOT_CONFIG_NETWORK.preprod) as never),
    );
    const currentTtl = await mutateAndSign(lock.signedTx, lock.wallet, (body) =>
      body.setTtl(unixTimeToEnclosingSlot(T0.getTime(), SLOT_CONFIG_NETWORK.preprod) as never),
    );
    for (const signedTx of [noTtl, lateTtl, expiredTtl, currentTtl]) {
      const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: signedTx });
      assert.equal(response.json().error, "TX_MISMATCH");
    }
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(lock.actionId)).status, "APPROVED");
    assert.equal((await row(lock.actionId)).external_ref, null);
    assert.equal(await approvalUsed(), null);
    assert.equal((await chainRows()).length, 0);

    // Refused attempts leave the original approval and ticket usable with a valid transaction.
    const valid = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(valid.json().status, "UNKNOWN");
    assert.deepEqual(chain.submitted, [lock.signedTx]);
  });

  test("a reconciliation that decides the action while the original call is in flight is not an error for that call", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.onSubmit = async () => {
      chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
      const decided = await reconcileAction({ transaction: savepointTransaction(db), chain }, { actionId: lock.actionId }, clock);
      assert.equal(decided.ok && decided.status, "SUCCEEDED");
    };
    const response = await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().status, "SUCCEEDED");
    assert.equal((await row(lock.actionId)).status, "SUCCEEDED");
    assert.equal((await chainRows())[0]!.status, "CONFIRMED");
  });

  test("reconciliation asks the chain about the stored transaction id", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("timeout");
    await execute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    chain.status = { status: "found", confirmations: 1, blockHeight: 10 };
    await reconcileAction({ transaction: savepointTransaction(db), chain }, { actionId: lock.actionId }, clock);
    assert.deepEqual(chain.queried, [lock.txId]);
  });

  test("a settlement signed by another key is refused and the action stays PENDING_APPROVAL", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await confirmedLock(server, cookie);
    const trace = (await chainRows())[0]!;
    const release = await settlementAction(server, cookie, "ESCROW_RELEASE", lock.actionId);
    const signed = await signedSettlementTx("ESCROW_RELEASE", db, lock.wallet, lock.address, release.actionId, scriptUtxoOf(lock.signedTx, trace.escrow_utxo_ref as string), T0.getTime());
    const other = await newWallet();
    const forged = await mutateAndSign(signed, other.wallet, () => {});
    chain.submitted = [];
    const response = await execute(server, cookie, { action_id: release.actionId, signed_tx: forged });
    assert.equal(response.json().error, "TX_MISMATCH");
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(release.actionId)).status, "PENDING_APPROVAL");
    assert.equal((await chainRows()).filter((r) => r.kind === "ESCROW_RELEASE").length, 0);
  });

  test("an agent cannot execute a release or refund", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await confirmedLock(server, cookie);
    const release = await settlementAction(server, cookie, "ESCROW_RELEASE", lock.actionId);
    const response = await server.inject({
      method: "POST",
      url: "/api/actions/execute",
      payload: { action_id: release.actionId, ticket: "svt_" + "A".repeat(43), signed_tx: lock.signedTx },
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.statusCode, 403);
    assert.equal((await row(release.actionId)).status, "PENDING_APPROVAL");
    const noTicket = await server.inject({
      method: "POST",
      url: "/api/actions/execute",
      payload: { action_id: release.actionId, signed_tx: lock.signedTx },
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(noTicket.statusCode, 400);
  });

  test("a confirmed lock commits only the reservation of the matching proposal", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const otherSupplier = await insertId("INSERT INTO suppliers (name, payee_address) VALUES ('Supplier B', $1) RETURNING id", [PAYEE]);
    const otherQuote = await insertId(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 50000.00, $3) RETURNING id",
      [procurementId, otherSupplier, JSON.stringify({ item: "Towels", quantity: 5 })],
    );
    const otherReservation = await insertId(
      "INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key) VALUES ($1, $2, 50000.00, 'RESERVED', 'k2') RETURNING id",
      [procurementId, agentId],
    );
    for (const [supplier, quote, total] of [[supplierId, quoteId, "70000.00"], [otherSupplier, otherQuote, "50000.00"]] as const) {
      const proposed = await server.inject({
        method: "POST",
        url: "/api/actions/evaluate",
        payload: { tool: "PROPOSE_PURCHASE", resource: `quotes/${supplier}`, parameters: { procurement_id: procurementId, quote_id: quote, total_lkr: total } },
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(proposed.statusCode, 200, proposed.body);
    }
    const lock = await confirmedLock(server, cookie);
    assert.ok(lock.actionId);
    assert.equal(await reservationStatus(), "COMMITTED");
    assert.equal((await db.query("SELECT status FROM budget_reservations WHERE id = $1", [otherReservation])).rows[0]!.status, "RESERVED");
  });
});
