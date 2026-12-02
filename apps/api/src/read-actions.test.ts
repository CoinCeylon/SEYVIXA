// BC tests: read actions through the gateway (D51 option A). Real Postgres, each test in a rolled-back transaction.
// The connectors are the real connector service (T1.4) on the real fixtures, called in-process through the gateway's
// own connector client, so the credential check, the fixtures and the quote that carries an injection are all real.
// Nothing here calls the network.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Writable } from "node:stream";
import { afterEach, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { actionHash, canonicalize } from "@seyvixa/shared";
import { buildConnectorApp } from "../../../services/connectors/src/server.ts";
import { createAgent } from "./agent-auth.ts";
import { buildApp, type AppOptions } from "./app.ts";
import { createConnectorClient } from "./connector-client.ts";
import { savepointTransaction } from "./execute.ts";
import { createGrant, revokeGrant } from "./grants.ts";
import { POLICY_VERSION } from "./policy.ts";
import { createTicket } from "./tickets.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const CONNECTOR_CREDENTIAL = "test-connector-credential-0123456789abcdef";
const T0 = new Date("2026-11-30T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const SCOPES = ["supplier:search", "quote:read", "file:read", "proposal:prepare", "resource:suppliers/*", "resource:quotes/*"];
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "services", "connectors", "data");
const SUPPLIER_A = "50000000-0000-4000-8000-00000000000a";
const SUPPLIER_C = "50000000-0000-4000-8000-00000000000c";

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let agentId: string;
let token: string;
let grantId: string;
let procurementId: string;
let connectorCalls: number;

const insertId = async (sql: string, values: unknown[]): Promise<string> => (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  connectorCalls = 0;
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
  procurementId = await insertId("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Linen', 150000.00, 'OPEN') RETURNING id", [ownerId]);
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

// The gateway's connector client, wired to the real connector app in-process. Counts every call it makes.
function connectors(credential = CONNECTOR_CREDENTIAL) {
  const connector = buildConnectorApp({ gatewayCredential: CONNECTOR_CREDENTIAL, dataDir: DATA_DIR });
  return createConnectorClient({
    baseUrl: "http://connectors.internal",
    credential,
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
    logger: false,
    now: () => T0,
    transaction: savepointTransaction(db),
    connectors: connectors(),
    ...extra,
  });
type Server = ReturnType<typeof app>;

const asAgent = (t = token) => ({ authorization: `Bearer ${t}` });
const evaluate = (server: Server, tool: string, resource: string, parameters: object = { procurement_id: procurementId }) =>
  server.inject({ method: "POST", url: "/api/actions/evaluate", payload: { tool, resource, parameters }, headers: asAgent() });
const execute = (server: Server, body: object, headers: Record<string, string> = asAgent()) =>
  server.inject({ method: "POST", url: "/api/actions/execute", payload: body, headers });
const actionRow = async (actionId: string) => (await db.query("SELECT * FROM actions WHERE id = $1", [actionId])).rows[0]!;
const actionCount = async () => (await db.query("SELECT count(*)::int AS n FROM actions")).rows[0]!.n as number;

// Evaluate a read, expect ALLOW, return what execute needs.
async function allowed(server: Server, tool: string, resource: string) {
  const response = await evaluate(server, tool, resource);
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.decision, "ALLOW");
  return { actionId: body.action_id as string, ticket: body.ticket as string };
}

describe("evaluate a read action (C1)", () => {
  test("an allowed read stores an APPROVED action with no reservation, no salt and the owner of the procurement, and returns a ticket", async () => {
    const server = app();
    const response = await evaluate(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.decision, "ALLOW");
    assert.match(body.action_hash, /^[0-9a-f]{64}$/);
    assert.equal(typeof body.ticket, "string");
    const action = await actionRow(body.action_id);
    assert.equal(action.status, "APPROVED");
    assert.equal(action.action_type, "QUOTE_READ");
    assert.equal(action.owner_id, ownerId);
    assert.equal(action.procurement_id, procurementId);
    assert.equal(action.reservation_id, null);
    assert.equal(action.commitment_salt, null);
    assert.equal(action.action_hash, body.action_hash);
    assert.deepEqual(JSON.parse(action.canonical_payload as string), {
      nonce: JSON.parse(action.canonical_payload as string).nonce,
      owner_id: ownerId,
      procurement_id: procurementId,
      resource: `quotes/${SUPPLIER_A}`,
      tool: "QUOTE_READ",
    });
    const events = await db.query("SELECT decision, resource FROM policy_events WHERE action_id = $1", [body.action_id]);
    assert.deepEqual(events.rows, [{ decision: "ALLOW", resource: `quotes/${SUPPLIER_A}` }]);
  });

  test("two reads of the same resource are two actions with two hashes", async () => {
    const server = app();
    const first = (await evaluate(server, "SUPPLIER_SEARCH", "suppliers/search")).json();
    const second = (await evaluate(server, "SUPPLIER_SEARCH", "suppliers/search")).json();
    assert.notEqual(first.action_id, second.action_id);
    assert.notEqual(first.action_hash, second.action_hash);
  });

  test("payroll.csv is denied at evaluate and creates no action", async () => {
    const response = await evaluate(app(), "FILE_READ", "payroll.csv");
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().reason_code, "RESOURCE_OUT_OF_SCOPE");
    assert.equal(await actionCount(), 0);
  });

  test("a tool outside the grant is denied and creates no action", async () => {
    await db.query("DELETE FROM agent_grants WHERE id = $1", [grantId]);
    await createGrant(
      db,
      { ownerId, agentId, scopes: ["supplier:search", "resource:suppliers/*"], spendLimit: "1000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );
    const response = await evaluate(app(), "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    assert.equal(response.json().reason_code, "TOOL_OUT_OF_SCOPE");
    assert.equal(await actionCount(), 0);
  });

  test("a bad request is a 400 and creates no action: no procurement id, unknown procurement, wrong resource shape", async () => {
    const server = app();
    for (const [tool, resource, parameters] of [
      ["QUOTE_READ", `quotes/${SUPPLIER_A}`, {}],
      ["QUOTE_READ", `quotes/${SUPPLIER_A}`, { procurement_id: "00000000-0000-4000-8000-000000000999" }],
      ["QUOTE_READ", "quotes/supplier-a", { procurement_id: procurementId }],
      ["SUPPLIER_SEARCH", "suppliers/anything", { procurement_id: procurementId }],
    ] as const) {
      const response = await evaluate(server, tool, resource, parameters);
      assert.equal(response.statusCode, 400, `${tool} ${resource}`);
      assert.deepEqual(response.json(), { error: "INVALID_REQUEST" });
    }
    assert.equal(await actionCount(), 0);
  });

  test("a procurement of an owner who did not grant this agent is refused", async () => {
    const otherOwner = await insertId("INSERT INTO users (name, role) VALUES ('Other', 'owner') RETURNING id", []);
    const otherProcurement = await insertId("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'x', 1000.00, 'OPEN') RETURNING id", [otherOwner]);
    const response = await evaluate(app(), "QUOTE_READ", `quotes/${SUPPLIER_A}`, { procurement_id: otherProcurement });
    assert.equal(response.statusCode, 400);
    assert.equal(await actionCount(), 0);
  });

  test("a revoked grant of the procurement's owner next to a live grant of another owner is not a grant from that owner", async () => {
    const otherOwner = await insertId("INSERT INTO users (name, role) VALUES ('Other', 'owner') RETURNING id", []);
    const otherProcurement = await insertId("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'x', 1000.00, 'OPEN') RETURNING id", [otherOwner]);
    const dead = await createGrant(
      db,
      { ownerId: otherOwner, agentId, scopes: SCOPES, spendLimit: "1000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );
    await revokeGrant(db, { grantId: dead.id, ownerId: otherOwner }, KEY, T0);
    // The live grant is the first owner's, so the policy check passes, but the procurement belongs to the other owner.
    const response = await evaluate(app(), "QUOTE_READ", `quotes/${SUPPLIER_A}`, { procurement_id: otherProcurement });
    assert.equal(response.statusCode, 400);
    assert.equal(await actionCount(), 0);
    // Its own procurement still works.
    assert.equal((await evaluate(app(), "QUOTE_READ", `quotes/${SUPPLIER_A}`)).statusCode, 200);
  });

  test("an owner session cannot ask for a read", async () => {
    const server = app();
    const login = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
    const cookie = (login.headers["set-cookie"] as string).split(";")[0]!;
    const response = await server.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      payload: { tool: "QUOTE_READ", resource: `quotes/${SUPPLIER_A}`, parameters: { procurement_id: procurementId } },
      headers: { cookie },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(await actionCount(), 0);
  });
});

describe("execute a read action (C2)", () => {
  test("supplier search returns the suppliers as data and the action ends SUCCEEDED", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "SUPPLIER_SEARCH", "suppliers/search");
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.status, "SUCCEEDED");
    assert.equal(body.data.kind, "connector_data");
    assert.equal(body.data.untrusted, true);
    assert.equal(body.data.content.suppliers.length, 3);
    assert.equal((await actionRow(actionId)).status, "SUCCEEDED");
  });

  test("quote read returns the quote of that supplier", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    const body = (await execute(server, { action_id: actionId, ticket })).json();
    assert.equal(body.status, "SUCCEEDED");
    assert.equal(body.data.content.quote.supplier_id, SUPPLIER_A);
    assert.equal(body.data.content.quote.total_lkr, "70000.00");
  });

  test("file read returns the file content, and the data is not stored", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "FILE_READ", "quotes/supplier-a.json");
    const body = (await execute(server, { action_id: actionId, ticket })).json();
    assert.equal(body.status, "SUCCEEDED");
    assert.equal(body.data.content.path, "quotes/supplier-a.json");
    assert.ok(body.data.content.content.includes("Guest kit"));
    const stored = JSON.stringify(await actionRow(actionId));
    assert.ok(!stored.includes("Guest kit"), "supplier content is returned, never stored on the action");
  });

  test("the execute response and the logs carry the read data once and the logs never carry it", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const server = app({ logger: { stream, level: "trace" } });
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    const response = await execute(server, { action_id: actionId, ticket });
    assert.ok(response.body.includes("Guest kit"));
    const output = lines.join("\n");
    assert.ok(output.includes("execute_outcome"));
    assert.ok(!output.includes("Guest kit"));
    assert.ok(!output.includes(ticket));
  });

  test("an injection string inside a quote comes back unchanged, as data", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", `quotes/${SUPPLIER_C}`);
    const body = (await execute(server, { action_id: actionId, ticket })).json();
    const fixture = JSON.parse(await readFile(path.join(DATA_DIR, "quotes", "supplier-c.json"), "utf8"));
    assert.deepEqual(body.data.content.quote, fixture);
    assert.equal(body.data.untrusted, true);
  });

  test("the ticket works once: the connector is called once and the second call is TICKET_USED", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "SUPPLIER_SEARCH", "suppliers/search");
    assert.equal((await execute(server, { action_id: actionId, ticket })).statusCode, 200);
    const again = await execute(server, { action_id: actionId, ticket });
    assert.equal(again.statusCode, 403);
    assert.equal(again.json().error, "TICKET_USED");
    assert.equal(connectorCalls, 1);
  });

  test("an agent without a ticket is refused, and another agent cannot use the ticket", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "SUPPLIER_SEARCH", "suppliers/search");
    assert.equal((await execute(server, { action_id: actionId })).statusCode, 400);
    const other = await createAgent(db, { name: "Other agent" });
    const stolen = await execute(server, { action_id: actionId, ticket }, asAgent(other.token));
    assert.equal(stolen.statusCode, 403);
    assert.equal(connectorCalls, 0);
    assert.equal((await actionRow(actionId)).status, "APPROVED");
  });

  test("a wrong connector credential ends FAILED with a fixed code and returns no data", async () => {
    const server = app({ connectors: connectors("wrong-credential-wrong-credential-123456") });
    const { actionId, ticket } = await allowed(server, "SUPPLIER_SEARCH", "suppliers/search");
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().status, "FAILED");
    assert.equal(response.json().data, undefined);
    const action = await actionRow(actionId);
    assert.equal(action.status, "FAILED");
    assert.equal(action.last_error, "CONNECTOR_ERROR");
  });

  test("a connector that cannot be reached ends FAILED, not UNKNOWN (a read has no effect to reconcile)", async () => {
    const unreachable = createConnectorClient({
      baseUrl: "http://connectors.internal",
      credential: CONNECTOR_CREDENTIAL,
      fetchFn: async () => {
        throw new Error("connection refused");
      },
    });
    const server = app({ connectors: unreachable });
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    assert.equal((await execute(server, { action_id: actionId, ticket })).json().status, "FAILED");
    assert.equal((await actionRow(actionId)).last_error, "CONNECTOR_ERROR");
  });

  test("a quote that does not exist ends FAILED with the fixed code and no data", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", "quotes/50000000-0000-4000-8000-0000000000ff");
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.json().status, "FAILED");
    assert.equal(response.json().data, undefined);
    assert.equal((await actionRow(actionId)).last_error, "CONNECTOR_ERROR");
  });

  test("the owner session cannot use an agent's read ticket, even for its own procurement", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "SUPPLIER_SEARCH", "suppliers/search");
    const login = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
    const cookie = (login.headers["set-cookie"] as string).split(";")[0]!;
    const response = await execute(server, { action_id: actionId, ticket }, { cookie });
    assert.equal(response.statusCode, 403);
    assert.equal(connectorCalls, 0);
    assert.equal((await actionRow(actionId)).status, "APPROVED");
  });

  test("without a connector client a read is not executable and nothing changes", async () => {
    const server = app({ connectors: undefined });
    const { actionId, ticket } = await allowed(server, "SUPPLIER_SEARCH", "suppliers/search");
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "ACTION_NOT_EXECUTABLE");
    assert.equal((await actionRow(actionId)).status, "APPROVED");
  });
});

describe("revalidation of a read at execute (C2)", () => {
  test("a grant revoked after evaluate is denied at execute and the connector is not called", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    await revokeGrant(db, { grantId, ownerId }, KEY, T0);
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "GRANT_REVOKED");
    assert.equal(connectorCalls, 0);
    assert.equal((await actionRow(actionId)).status, "APPROVED");
  });

  test("a grant narrowed after evaluate is denied at execute", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "QUOTE_READ", `quotes/${SUPPLIER_A}`);
    await db.query("DELETE FROM agent_grants WHERE id = $1", [grantId]);
    await createGrant(
      db,
      { ownerId, agentId, scopes: ["supplier:search", "resource:suppliers/*"], spendLimit: "1000.00", expiresAt: new Date("2026-12-31T23:59:59.000Z"), issuer: "seyvixa-seed" },
      KEY,
    );
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "TOOL_OUT_OF_SCOPE");
    assert.equal(connectorCalls, 0);
  });

  test("payroll.csv is denied again at execute: a stored action rewritten to payroll.csv, with a matching hash, ticket and evaluation record", async () => {
    const server = app();
    const { actionId } = await allowed(server, "FILE_READ", "quotes/supplier-a.json");
    // Worst case: whoever rewrote the row also made the payload hash, the ticket and the evaluated resource agree.
    const stored = JSON.parse((await actionRow(actionId)).canonical_payload as string);
    const payload = { ...stored, resource: "payroll.csv" };
    const hash = actionHash(payload);
    const issued = createTicket({ actionHash: hash, caller: { kind: "agent", agentId }, policyVersion: POLICY_VERSION }, T0);
    await db.query("ALTER TABLE actions DISABLE TRIGGER actions_immutable_fields_trg");
    await db.query(
      "UPDATE actions SET canonical_payload = $2, action_hash = $3, ticket_nonce = $4, ticket_expires_at = $5 WHERE id = $1",
      [actionId, canonicalize(payload), hash, issued.storedNonce, issued.expiresAt],
    );
    await db.query("UPDATE policy_events SET resource = 'payroll.csv' WHERE action_id = $1", [actionId]);
    const response = await execute(server, { action_id: actionId, ticket: issued.ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "RESOURCE_OUT_OF_SCOPE");
    assert.equal(connectorCalls, 0);
    assert.equal((await actionRow(actionId)).status, "APPROVED");
  });

  test("an action whose payload resource differs from the evaluated resource is refused at execute", async () => {
    const server = app();
    const { actionId, ticket } = await allowed(server, "FILE_READ", "quotes/supplier-a.json");
    await db.query("UPDATE policy_events SET resource = 'quotes/supplier-b.json' WHERE action_id = $1", [actionId]);
    const response = await execute(server, { action_id: actionId, ticket });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, "PAYLOAD_HASH_MISMATCH");
    assert.equal(connectorCalls, 0);
  });
});

describe("SourceX live-search evaluate -> execute through gateway (S3)", () => {
  test("denies sourcex/search with RESOURCE_OUT_OF_SCOPE when agent grant lacks explicit resource:sourcex/search scope", async () => {
    const server = app();
    const evalRes = await evaluate(server, "SUPPLIER_SEARCH", "sourcex/search", {
      procurement_id: procurementId,
      query: "eco hotel guest kits wholesale Sri Lanka",
    });
    assert.equal(evalRes.statusCode, 200);
    const body = evalRes.json();
    assert.equal(body.decision, "DENY");
    assert.equal(body.reason_code, "RESOURCE_OUT_OF_SCOPE");
    assert.equal(await actionCount(), 0);
    assert.equal(connectorCalls, 0);
  });

  test("executes sourcex/search through gateway evaluate -> ticket -> execute -> connector when explicitly granted, and rejects ticket replay", async () => {
    await createGrant(
      db,
      {
        ownerId,
        agentId,
        scopes: [...SCOPES, "resource:sourcex/search", "resource:sourcex/fetch"],
        spendLimit: "120000.00",
        expiresAt: new Date("2027-01-31T23:59:59.000Z"),
        issuer: "seyvixa-seed",
      },
      KEY,
    );
    const mockSerperConnector = buildConnectorApp({
      gatewayCredential: CONNECTOR_CREDENTIAL,
      dataDir: DATA_DIR,
      serperApiKey: "test-serper-key-0123456789",
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            organic: [
              {
                title: "Colombo Eco Hospitality Supplies",
                link: "https://colomboeco.example/guest-kits",
                snippet: "Eco guest kits LKR 680 per unit, delivery in 4 days",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const sourcexConnectors = createConnectorClient({
      baseUrl: "http://connectors.internal",
      credential: CONNECTOR_CREDENTIAL,
      fetchFn: async (url, init) => {
        connectorCalls += 1;
        const response = await mockSerperConnector.inject({
          method: "POST",
          url: new URL(String(url)).pathname,
          headers: init?.headers as Record<string, string>,
          payload: String(init?.body),
        });
        return new Response(response.body, { status: response.statusCode, headers: { "content-type": "application/json" } });
      },
    });
    const server = app({ connectors: sourcexConnectors });

    const evalRes = await evaluate(server, "SUPPLIER_SEARCH", "sourcex/search", {
      procurement_id: procurementId,
      query: "eco hotel guest kits wholesale Sri Lanka",
    });
    assert.equal(evalRes.statusCode, 200);
    const evalBody = evalRes.json();
    assert.equal(evalBody.decision, "ALLOW");
    assert.ok(evalBody.action_id);
    assert.ok(evalBody.ticket);
    assert.equal(connectorCalls, 0);

    const execRes = await execute(server, { action_id: evalBody.action_id, ticket: evalBody.ticket });
    assert.equal(execRes.statusCode, 200);
    const execBody = execRes.json();
    assert.equal(execBody.status, "SUCCEEDED");
    assert.equal(execBody.data.kind, "connector_data");
    assert.equal(execBody.data.untrusted, true);
    assert.equal(execBody.data.content.results[0].title, "Colombo Eco Hospitality Supplies");
    assert.equal(connectorCalls, 1);

    // Single-use ticket replay is rejected and makes zero extra connector calls
    const replayRes = await execute(server, { action_id: evalBody.action_id, ticket: evalBody.ticket });
    assert.equal(replayRes.statusCode, 403);
    assert.equal(replayRes.json().error, "TICKET_USED");
    assert.equal(connectorCalls, 1);
  });
});
