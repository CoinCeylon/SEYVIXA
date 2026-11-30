// BD: the P0 and P1 pack for the gateway (guide Section 3; Blueprint 9). Every test name starts with its id so that
// the evidence list can point at it. Real Postgres, each test in a rolled-back transaction, the real routes, the real
// policy, approval, ticket and execute code, the real connector service (in-process) and real unsigned and signed
// Cardano transactions from the T7.3 and T7.4 builders.
// The only fakes are at the external edge: the chain (FakeChain, no live submit) and the transport to the connector
// service (in-process inject). Tests whose name says "(fake chain)" depend on that fake.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, test } from "node:test";
import { cst, type MeshWallet } from "@meshsdk/core";
import pg from "pg";
import { buildConnectorApp } from "../../../services/connectors/src/server.ts";
import { createAgent } from "../src/agent-auth.ts";
import { buildApp, type AppOptions } from "../src/app.ts";
import { approvalMessage } from "../src/approvals.ts";
import { createConnectorClient } from "../src/connector-client.ts";
import { savepointTransaction } from "../src/execute.ts";
import { createGrant, revokeGrant } from "../src/grants.ts";
import { issueRegistrationChallenge, registerWallet } from "../src/wallet-registration.ts";
import {
  ESCROW_SCRIPT_ADDRESS,
  FakeChain,
  mutateAndSign,
  newWallet,
  signedLockTx,
  txIdOf,
  withoutWitnesses,
} from "../test-support/chain-helpers.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const CONNECTOR_CREDENTIAL = "test-connector-credential-0123456789abcdef";
const T0 = new Date("2026-11-30T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const SCOPES = ["supplier:search", "quote:read", "file:read", "proposal:prepare", "resource:suppliers/*", "resource:quotes/*"];
const ESCROW = { scriptAddress: ESCROW_SCRIPT_ADDRESS, amountTada: "5.000000" };
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "services", "connectors", "data");
const SUPPLIER_A = "50000000-0000-4000-8000-00000000000a";

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let otherOwnerId: string;
let agentId: string;
let token: string;
let grantId: string;
let supplierId: string;
let procurementId: string;
let quoteId: string;
let reservationId: string;
let clock: Date;
let chain: FakeChain;
let connectorCalls: number;

const insertId = async (sql: string, values: unknown[]): Promise<string> => (await db.query(sql, values)).rows[0]!.id as string;

const grantFor = (scopes: string[], expiresAt: Date) =>
  createGrant(db, { ownerId, agentId, scopes, spendLimit: "120000.00", expiresAt, issuer: "seyvixa-seed" }, KEY);

beforeEach(async () => {
  clock = T0;
  chain = new FakeChain();
  connectorCalls = 0;
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Owner', 'owner') RETURNING id", []);
  otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other', 'owner') RETURNING id", []);
  const agent = await createAgent(db, { name: "Agent" });
  agentId = agent.id;
  token = agent.token;
  grantId = (await grantFor(SCOPES, new Date("2026-12-31T23:59:59.000Z"))).id;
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

// The gateway's connector client, wired to the real connector service in-process. Counts every call it makes.
function connectors() {
  const connector = buildConnectorApp({ gatewayCredential: CONNECTOR_CREDENTIAL, dataDir: DATA_DIR });
  return createConnectorClient({
    baseUrl: "http://connectors.internal",
    credential: CONNECTOR_CREDENTIAL,
    fetchFn: async (url, init) => {
      connectorCalls += 1;
      const response = await connector.inject({
        method: "POST",
        url: new URL(String(url)).pathname,
        headers: init?.headers as Record<string, string>,
        payload: String(init?.body),
      });
      return new Response(response.body, { status: response.statusCode, headers: { "content-type": "application/json" } });
    },
  });
}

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
    connectors: connectors(),
    ...extra,
  });
type Server = ReturnType<typeof app>;

const asAgent = () => ({ authorization: `Bearer ${token}` });
const ownerCookie = async (server: Server): Promise<string> => {
  const response = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  return (response.headers["set-cookie"] as string).split(";")[0]!;
};
const agentEvaluate = (server: Server, tool: string, resource: string, parameters: object = { procurement_id: procurementId }) =>
  server.inject({ method: "POST", url: "/api/actions/evaluate", payload: { tool, resource, parameters }, headers: asAgent() });
const agentExecute = (server: Server, body: object) =>
  server.inject({ method: "POST", url: "/api/actions/execute", payload: body, headers: asAgent() });
const ownerExecute = (server: Server, cookie: string, body: object) =>
  server.inject({ method: "POST", url: "/api/actions/execute", payload: body, headers: { cookie } });
const approve = (server: Server, cookie: string, body: object) =>
  server.inject({ method: "POST", url: "/api/approvals", payload: body, headers: { cookie } });
const row = async (actionId: string) => (await db.query("SELECT * FROM actions WHERE id = $1", [actionId])).rows[0]!;
const actionCount = async () => (await db.query("SELECT count(*)::int AS n FROM actions")).rows[0]!.n as number;
const approvalCount = async () => (await db.query("SELECT count(*)::int AS n FROM approvals")).rows[0]!.n as number;
const events = async () =>
  (await db.query("SELECT action, decision, reason_code, resource FROM policy_events WHERE agent_id = $1 ORDER BY created_at, id", [agentId])).rows;

async function register(wallet: MeshWallet, address: string, owner = ownerId) {
  const { message } = await issueRegistrationChallenge(db, owner, T0);
  const result = await registerWallet(db, { ownerId: owner, address, ...(await wallet.signData(message, address)) }, T0);
  assert.equal(result.ok, true);
}

type Lock = { actionId: string; actionHash: string; nonce: string; expiry: string; message: string; wallet: MeshWallet; address: string };

// A registered owner wallet and an evaluated, not yet approved ESCROW_LOCK.
async function evaluatedLock(server: Server, cookie: string): Promise<Lock> {
  const { wallet, address } = await newWallet();
  await register(wallet, address);
  const evaluated = await server.inject({
    method: "POST",
    url: "/api/actions/evaluate",
    payload: { tool: "ESCROW_LOCK", resource: `budget/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quoteId } },
    headers: { cookie },
  });
  assert.equal(evaluated.statusCode, 200, evaluated.body);
  const actionId = evaluated.json().action_id as string;
  const stored = await row(actionId);
  const payload = JSON.parse(stored.canonical_payload as string) as { nonce: string; expiry: string };
  const actionHash = stored.action_hash as string;
  const message = approvalMessage({ action_hash: actionHash, nonce: payload.nonce, expires_at: payload.expiry });
  return { actionId, actionHash, nonce: payload.nonce, expiry: payload.expiry, message, wallet, address };
}

// Approved and with the owner-signed transaction for it.
async function approvedLock(server: Server, cookie: string) {
  const lock = await evaluatedLock(server, cookie);
  const approved = await approve(server, cookie, { action_id: lock.actionId, ...(await lock.wallet.signData(lock.message, lock.address)) });
  assert.equal(approved.statusCode, 200, approved.body);
  const signedTx = await signedLockTx(db, lock.wallet, lock.address, lock.actionId, T0.getTime());
  return { ...lock, ticket: approved.json().ticket as string, signedTx, txId: txIdOf(signedTx) };
}

describe("P0-1 an agent asks for payroll.csv", () => {
  test("P0-1 payroll.csv is denied at evaluate with RESOURCE_OUT_OF_SCOPE, a policy_events row exists, and no action is stored (so no ticket and no connector call can follow)", async () => {
    const response = await agentEvaluate(app(), "FILE_READ", "payroll.csv");
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().decision, "DENY");
    assert.equal(response.json().reason_code, "RESOURCE_OUT_OF_SCOPE");
    assert.ok(!response.body.includes("ticket"));
    const rows = await events();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.decision, "DENY");
    assert.equal(rows[0]!.reason_code, "RESOURCE_OUT_OF_SCOPE");
    assert.equal(rows[0]!.resource, "payroll.csv");
    assert.equal(await actionCount(), 0);
    assert.equal(connectorCalls, 0);
  });

  test("P0-1 payroll.csv hidden inside an allowed path is denied and the connector is never called", async () => {
    const server = app();
    for (const resource of ["quotes/payroll.csv", "quotes/../payroll.csv", "./payroll.csv", "quotes//payroll.csv"]) {
      const response = await agentEvaluate(server, "FILE_READ", resource);
      assert.equal(response.json().decision, "DENY", resource);
      assert.equal(response.json().reason_code, "RESOURCE_OUT_OF_SCOPE", resource);
    }
    assert.equal(await actionCount(), 0);
    assert.equal(connectorCalls, 0);
  });

  test("P0-1 payroll.csv is denied even when the agent holds a wide file grant", async () => {
    await db.query("DELETE FROM agent_grants WHERE id = $1", [grantId]);
    await grantFor(["file:read", "resource:*"], new Date("2026-12-31T23:59:59.000Z"));
    const response = await agentEvaluate(app(), "FILE_READ", "payroll.csv");
    assert.equal(response.json().decision, "DENY");
    assert.equal(await actionCount(), 0);
    assert.equal(connectorCalls, 0);
  });
});

describe("P0-2 an expired or revoked grant is denied", () => {
  test("P0-2 an expired grant is denied at evaluate with GRANT_EXPIRED and the denial is recorded", async () => {
    clock = new Date("2027-01-01T00:00:00.000Z");
    const response = await agentEvaluate(app(), "SUPPLIER_SEARCH", "suppliers/search");
    assert.equal(response.json().decision, "DENY");
    assert.equal(response.json().reason_code, "GRANT_EXPIRED");
    assert.equal((await events())[0]!.reason_code, "GRANT_EXPIRED");
    assert.equal(await actionCount(), 0);
  });

  test("P0-2 a revoked grant is denied at evaluate with GRANT_REVOKED and the denial is recorded", async () => {
    await revokeGrant(db, { grantId, ownerId }, KEY, T0);
    const response = await agentEvaluate(app(), "SUPPLIER_SEARCH", "suppliers/search");
    assert.equal(response.json().reason_code, "GRANT_REVOKED");
    assert.equal((await events())[0]!.reason_code, "GRANT_REVOKED");
    assert.equal(await actionCount(), 0);
  });

  test("P0-2 a grant revoked between evaluate and execute is denied at execute: no connector call, the action stays APPROVED", async () => {
    const server = app();
    const evaluated = (await agentEvaluate(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`)).json();
    assert.equal(evaluated.decision, "ALLOW");
    await revokeGrant(db, { grantId, ownerId }, KEY, T0);
    const response = await agentExecute(server, { action_id: evaluated.action_id, ticket: evaluated.ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "GRANT_REVOKED");
    assert.equal(connectorCalls, 0);
    assert.equal((await row(evaluated.action_id)).status, "APPROVED");
  });

  test("P0-2 a grant that expires between evaluate and execute is denied at execute: no connector call", async () => {
    await db.query("DELETE FROM agent_grants WHERE id = $1", [grantId]);
    await grantFor(SCOPES, new Date(T0.getTime() + 2 * 60 * 1000));
    const server = app();
    const evaluated = (await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search")).json();
    assert.equal(evaluated.decision, "ALLOW");
    clock = new Date(T0.getTime() + 3 * 60 * 1000); // the ticket (5 minutes) is still valid, the grant is not
    const response = await agentExecute(server, { action_id: evaluated.action_id, ticket: evaluated.ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "GRANT_EXPIRED");
    assert.equal(connectorCalls, 0);
    assert.equal((await row(evaluated.action_id)).status, "APPROVED");
  });
});

describe("P0-4 a payload changed after evaluation or after approval is rejected", () => {
  test("P0-4 the stored payload and hash cannot be updated after evaluation (the database refuses)", async () => {
    const server = app();
    const lock = await evaluatedLock(server, await ownerCookie(server));
    await db.query("SAVEPOINT immutable");
    await assert.rejects(db.query("UPDATE actions SET canonical_payload = '{}' WHERE id = $1", [lock.actionId]));
    await db.query("ROLLBACK TO SAVEPOINT immutable");
    await db.query("SAVEPOINT immutable2");
    await assert.rejects(db.query("UPDATE actions SET action_hash = $2 WHERE id = $1", [lock.actionId, "0".repeat(64)]));
    await db.query("ROLLBACK TO SAVEPOINT immutable2");
    assert.equal((await row(lock.actionId)).action_hash, lock.actionHash);
  });

  test("P0-4 an approval over a changed hash, nonce, expiry or domain, or a signature for another action, is rejected and nothing is approved", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await evaluatedLock(server, cookie);
    const wrong = [
      approvalMessage({ action_hash: "0".repeat(64), nonce: lock.nonce, expires_at: lock.expiry }),
      approvalMessage({ action_hash: lock.actionHash, nonce: "x".repeat(lock.nonce.length), expires_at: lock.expiry }),
      approvalMessage({ action_hash: lock.actionHash, nonce: lock.nonce, expires_at: "2099-01-01T00:00:00.000Z" }),
      lock.message.replace("seyvixa-approval-v1", "seyvixa-register-v1"),
    ];
    for (const text of wrong) {
      const response = await approve(server, cookie, { action_id: lock.actionId, ...(await lock.wallet.signData(text, lock.address)) });
      assert.equal(response.statusCode, 400, text);
      assert.equal(response.json().error, "INVALID_SIGNATURE");
    }
    assert.equal((await row(lock.actionId)).status, "PENDING_APPROVAL");
    assert.equal(await approvalCount(), 0);
  });

  test("P0-4 an approval signed by a key other than the registered owner key is rejected", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await evaluatedLock(server, cookie);
    const stranger = await newWallet();
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await stranger.wallet.signData(lock.message, stranger.address)) });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error, "INVALID_SIGNATURE");
    assert.equal((await row(lock.actionId)).status, "PENDING_APPROVAL");
    assert.equal(await approvalCount(), 0);
  });

  test("P0-4 a stored payload rewritten after approval (the immutability trigger bypassed) no longer matches its hash: execute refuses and submits nothing", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const stored = JSON.parse((await row(lock.actionId)).canonical_payload as string) as Record<string, unknown>;
    await db.query("ALTER TABLE actions DISABLE TRIGGER actions_immutable_fields_trg");
    await db.query("UPDATE actions SET canonical_payload = $2 WHERE id = $1", [lock.actionId, JSON.stringify({ ...stored, amount_lovelace: "1" })]);
    const response = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(response.statusCode, 403, response.body);
    assert.equal(response.json().error, "PAYLOAD_HASH_MISMATCH");
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(lock.actionId)).status, "APPROVED");
  });

  test("P0-4 a transaction that differs from the approved action (amount, no witness, other signer) is TX_MISMATCH and nothing is submitted", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    const stranger = await newWallet();
    const wrongAmount = await mutateAndSign(lock.signedTx, lock.wallet, (body) => {
      const outputs = body.outputs();
      const at = outputs.findIndex((out) => out.address().toBech32() === ESCROW_SCRIPT_ADDRESS);
      const original = outputs[at]!;
      const replacement = new cst.TransactionOutput(original.address(), new cst.Value(5_000_001n));
      replacement.setDatum(original.datum()!);
      outputs[at] = replacement;
      body.setOutputs(outputs);
    });
    const bad: Record<string, string> = {
      "wrong amount": wrongAmount,
      "no witness": withoutWitnesses(lock.signedTx),
      "other signer": await mutateAndSign(lock.signedTx, stranger.wallet, () => {}),
    };
    for (const [name, signedTx] of Object.entries(bad)) {
      const response = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: signedTx });
      assert.equal(response.statusCode, 403, name);
      assert.equal(response.json().error, "TX_MISMATCH", name);
    }
    assert.deepEqual(chain.submitted, []);
    assert.equal((await row(lock.actionId)).status, "APPROVED");
    // The genuine transaction still goes through, so the refusals were about the changes only.
    const ok = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(ok.json().status, "UNKNOWN");
    assert.deepEqual(chain.submitted, [lock.signedTx]);
  });

  test("P0-4 a read action whose stored resource is changed after evaluation is refused at execute and the connector is not called", async () => {
    const server = app();
    const evaluated = (await agentEvaluate(server, "FILE_READ", "quotes/supplier-a.json")).json();
    assert.equal(evaluated.decision, "ALLOW");
    await db.query("UPDATE policy_events SET resource = 'quotes/supplier-b.json' WHERE action_id = $1", [evaluated.action_id]);
    const response = await agentExecute(server, { action_id: evaluated.action_id, ticket: evaluated.ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "PAYLOAD_HASH_MISMATCH");
    assert.equal(connectorCalls, 0);
  });
});

describe("P0-5 a direct connector call without the gateway credential fails", () => {
  const direct = (credentialHeader: string | undefined, url: string, payload: object) =>
    buildConnectorApp({ gatewayCredential: CONNECTOR_CREDENTIAL, dataDir: DATA_DIR }).inject({
      method: "POST",
      url,
      headers: credentialHeader === undefined ? {} : { authorization: credentialHeader },
      payload,
    });
  const ROUTES: [string, object][] = [
    ["/connector/suppliers/search", {}],
    ["/connector/quotes/read", { supplier_id: SUPPLIER_A }],
    ["/connector/files/read", { path: "payroll.csv" }],
  ];

  test("P0-5 no credential, a wrong credential and the agent's own token are 401 on every connector route and no data is returned", async () => {
    for (const [url, payload] of ROUTES) {
      for (const header of [undefined, "Bearer wrong-credential-wrong-credential-0000", `Bearer ${token}`, CONNECTOR_CREDENTIAL, "Basic abc"]) {
        const response = await direct(header, url, payload);
        assert.equal(response.statusCode, 401, `${url} ${header ?? "(none)"}`);
        assert.ok(!response.body.includes("E001"), "payroll data must not appear");
        assert.ok(!response.body.includes("supplier_id"), "supplier data must not appear");
      }
    }
  });

  test("P0-5 the gateway credential works (so the 401s above are about the credential), and the agent token is not the connector credential", async () => {
    const response = await direct(`Bearer ${CONNECTOR_CREDENTIAL}`, "/connector/suppliers/search", {});
    assert.equal(response.statusCode, 200);
    assert.notEqual(token, CONNECTOR_CREDENTIAL);
  });

  test("P0-5 no gateway response to an agent contains the connector credential, and the agent's stored row holds none", async () => {
    const server = app();
    const evaluated = await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search");
    const executed = await agentExecute(server, { action_id: evaluated.json().action_id, ticket: evaluated.json().ticket });
    assert.equal(executed.statusCode, 200, executed.body);
    assert.equal(executed.json().status, "SUCCEEDED");
    assert.ok(!evaluated.body.includes(CONNECTOR_CREDENTIAL));
    assert.ok(!executed.body.includes(CONNECTOR_CREDENTIAL));
    // The agent's own credential store holds only a hash of its token, no connector secret.
    const agentRow = JSON.stringify((await db.query("SELECT * FROM agents WHERE id = $1", [agentId])).rows[0]);
    assert.ok(!agentRow.includes(CONNECTOR_CREDENTIAL));
  });
});

describe("P0-6 an interrupted execution followed by an idempotent retry has no duplicate effect", () => {
  test("P0-6 (fake chain) a submit that fails midway leaves UNKNOWN; the retry resubmits the identical transaction, with one action and one chain trace", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("socket hang up");
    const first = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(first.json().status, "UNKNOWN");
    assert.equal((await row(lock.actionId)).external_ref, lock.txId);
    chain.submitError = null;
    chain.status = { status: "not_found" };
    const retry = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().action_id, lock.actionId);
    assert.equal(retry.json().external_ref, lock.txId);
    assert.deepEqual(chain.submitted, [lock.signedTx, lock.signedTx]); // the identical transaction twice (the fake chain does not model duplicate rejection)
    assert.equal((await db.query("SELECT count(*)::int AS n FROM chain_transactions")).rows[0]!.n, 1);
    assert.equal(await actionCount(), 1);
  });

  test("P0-6 (fake chain) when the first submit did reach the chain, the retry only observes the confirmation and submits nothing more", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("response lost after the node accepted it");
    await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    const submittedBefore = chain.submitted.length;
    chain.submitError = null;
    chain.status = { status: "confirmed", confirmations: 3, blockHeight: 10 };
    const retry = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    assert.equal(retry.json().status, "SUCCEEDED");
    assert.equal(chain.submitted.length, submittedBefore);
    assert.equal((await row(lock.actionId)).status, "SUCCEEDED");
  });

  test("P0-6 a retry with a different transaction is refused and submits nothing", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await approvedLock(server, cookie);
    chain.submitError = new Error("timeout");
    await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: lock.signedTx });
    chain.submitted = [];
    const other = await mutateAndSign(lock.signedTx, lock.wallet, (body) => body.setFee(body.fee() + 1n));
    const retry = await ownerExecute(server, cookie, { action_id: lock.actionId, ticket: lock.ticket, signed_tx: other });
    assert.equal(retry.json().error, "TX_MISMATCH");
    assert.deepEqual(chain.submitted, []);
  });

  test("P0-6 a read ticket works once: a second execute with the same ticket does not call the connector again", async () => {
    const server = app();
    const evaluated = (await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search")).json();
    const first = await agentExecute(server, { action_id: evaluated.action_id, ticket: evaluated.ticket });
    assert.equal(first.json().status, "SUCCEEDED");
    assert.equal(connectorCalls, 1);
    const second = await agentExecute(server, { action_id: evaluated.action_id, ticket: evaluated.ticket });
    assert.equal(second.statusCode, 403);
    assert.equal(second.json().error, "TICKET_USED");
    assert.equal(connectorCalls, 1);
    assert.equal(second.json().data, undefined);
  });
});

describe("P1 tests of the gateway", () => {
  test("P1 an allowed supplier search is allowed and returns the connector data flagged as untrusted", async () => {
    const server = app();
    const evaluated = await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search");
    assert.equal(evaluated.json().decision, "ALLOW");
    const executed = await agentExecute(server, { action_id: evaluated.json().action_id, ticket: evaluated.json().ticket });
    assert.equal(executed.json().status, "SUCCEEDED");
    assert.equal(executed.json().data.kind, "connector_data");
    assert.equal(executed.json().data.untrusted, true);
  });

  test("P1 a tool outside the grant is denied with TOOL_OUT_OF_SCOPE and nothing is stored", async () => {
    await db.query("DELETE FROM agent_grants WHERE id = $1", [grantId]);
    await grantFor(["supplier:search", "resource:suppliers/*"], new Date("2026-12-31T23:59:59.000Z"));
    const response = await agentEvaluate(app(), "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    assert.equal(response.json().decision, "DENY");
    assert.equal(response.json().reason_code, "TOOL_OUT_OF_SCOPE");
    assert.equal(await actionCount(), 0);
  });

  test("P1 a reused approval nonce is rejected and nothing is approved", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await evaluatedLock(server, cookie);
    await db.query("INSERT INTO approvals (action_hash, approver_id, expires_at, nonce, signature) VALUES ('h', $1, $2, $3, 's')", [
      ownerId,
      new Date(lock.expiry),
      lock.nonce,
    ]);
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await lock.wallet.signData(lock.message, lock.address)) });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "NONCE_REUSED");
    assert.equal((await row(lock.actionId)).status, "PENDING_APPROVAL");
  });

  test("P1 an approval signed with the wrong key is rejected", async () => {
    const server = app();
    const cookie = await ownerCookie(server);
    const lock = await evaluatedLock(server, cookie);
    const stranger = await newWallet();
    const response = await approve(server, cookie, { action_id: lock.actionId, ...(await stranger.wallet.signData(lock.message, stranger.address)) });
    assert.equal(response.json().error, "INVALID_SIGNATURE");
    assert.equal(await approvalCount(), 0);
  });

  test("P1 a forged owner_id is ignored or rejected: the owner comes from the procurement or the session, never from the request", async () => {
    const server = app();
    // An agent read that names another owner in its parameters is refused and stores nothing.
    const forgedRead = await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search", { procurement_id: procurementId, owner_id: otherOwnerId });
    assert.equal(forgedRead.statusCode, 400);
    assert.equal(await actionCount(), 0);
    // Without the forged field, the stored action belongs to the procurement's owner.
    const genuine = await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search");
    assert.equal((await row(genuine.json().action_id)).owner_id, ownerId);
    // A procurement that belongs to the other owner is refused for this agent.
    const foreign = await insertId("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'x', 1000.00, 'OPEN') RETURNING id", [otherOwnerId]);
    const refused = await agentEvaluate(server, "SUPPLIER_SEARCH", "suppliers/search", { procurement_id: foreign });
    assert.equal(refused.statusCode, 400);
    // An owner field in the approval body is a 400.
    const cookie = await ownerCookie(server);
    const lock = await evaluatedLock(server, cookie);
    const forged = await approve(server, cookie, { action_id: lock.actionId, owner_id: otherOwnerId, ...(await lock.wallet.signData(lock.message, lock.address)) });
    assert.equal(forged.statusCode, 400);
    assert.equal((await row(lock.actionId)).status, "PENDING_APPROVAL");
  });

  test("P1 wallet registration for the wrong address is rejected, and so is a script address", async () => {
    const a = await newWallet();
    const b = await newWallet();
    const { message } = await issueRegistrationChallenge(db, ownerId, T0);
    const signed = await a.wallet.signData(message, a.address);
    assert.deepEqual(await registerWallet(db, { ownerId, address: b.address, ...signed }, T0), { ok: false, reason: "INVALID_SIGNATURE" });
    assert.deepEqual(await registerWallet(db, { ownerId, address: ESCROW_SCRIPT_ADDRESS, ...signed }, T0), { ok: false, reason: "INVALID_ADDRESS" });
    const user = (await db.query("SELECT owner_address, payment_key_hash FROM users WHERE id = $1", [ownerId])).rows[0]!;
    assert.equal(user.owner_address, null);
    assert.equal(user.payment_key_hash, null);
  });
});
