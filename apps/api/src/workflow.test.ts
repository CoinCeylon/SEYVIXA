// Connected Owner-Controlled AI Procurement Workflow Integration Tests (WF-01..WF-05)
// Real PostgreSQL (rolled back per test) + real Fastify gateway + real BudgetGuard + real Ed25519 QuoteShield + ActionTwin.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { createBudgetGuard, createGetBudget } from "@seyvixa/budget";
import { QUOTE_SHIELD_DOMAIN, type CanonicalQuotePayload } from "@seyvixa/shared";
import { buildApp, type AppOptions } from "./app.ts";
import { createAgent } from "./agent-auth.ts";
import { savepointTransaction } from "./execute.ts";
import { createGrant } from "./grants.ts";
import {
  enrollSupplierSigningKey,
  generateSupplierEd25519KeyPair,
  issueSupplierKeyChallenge,
  revokeSupplierSigningKey,
  signCanonicalQuote,
  signEd25519MessageHex,
} from "./quote-shield.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set.");

const KEY = "test-grant-key-not-a-secret";
const T0 = new Date("2026-12-08T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-wf", password: "a-test-password-123" };
const ESCROW = {
  scriptAddress:
    "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg",
  amountTada: "5.000000",
};
const PAYEE_A = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let otherOwnerId: string;
let supplierId: string;
let procurementId: string;
let agentId: string;
let agentToken: string;
let clock: Date;

const insertId = async (sql: string, values: unknown[] = []): Promise<string> =>
  (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  clock = T0;
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId(
    "INSERT INTO users (name, role, owner_address, payment_pubkey, payment_key_hash) VALUES ('WF Owner', 'owner', $1, $2, $3) RETURNING id",
    [
      "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae",
      "bb".repeat(32),
      "aa".repeat(28),
    ],
  );
  otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other Owner', 'owner') RETURNING id");
  supplierId = await insertId("INSERT INTO suppliers (name, payee_address) VALUES ('Supplier A', $1) RETURNING id", [PAYEE_A]);
  procurementId = await insertId(
    "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, '100 guest kits by 2026-12-20', 120000.00, 'open') RETURNING id",
    [ownerId],
  );
  const created = await createAgent(db, { name: "Finance Agent" });
  agentId = created.id;
  agentToken = created.token;
  await createGrant(
    db,
    {
      agentId,
      ownerId,
      scopes: ["proposal:prepare", "budget:reserve", "quote:read", "resource:quotes/*"],
      spendLimit: "100000.00",
      expiresAt: new Date(T0.getTime() + 48 * 60 * 60 * 1000),
      issuer: "owner",
    },
    KEY,
  );
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

const app = (extra: Partial<AppOptions> = {}) => {
  const tx = savepointTransaction(db);
  return buildApp({
    db,
    ownerLogin: OWNER_LOGIN,
    ownerId,
    integrityKey: KEY,
    escrow: ESCROW,
    budget: createBudgetGuard(tx),
    getBudget: createGetBudget(db),
    transaction: tx,
    logger: false,
    now: () => clock,
    ...extra,
  });
};

async function loginOwner(server: ReturnType<typeof app>) {
  const res = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  assert.equal(res.statusCode, 200);
  return { cookie: (res.headers["set-cookie"] as string).split(";")[0]! };
}

async function seedSignedQuote(server: ReturnType<typeof app>, headers: { cookie: string }) {
  const pair = generateSupplierEd25519KeyPair();
  const ch = await issueSupplierKeyChallenge(db, { supplierId, ownerId }, clock);
  const pop = signEd25519MessageHex(ch.message, pair.privateKeyPem);
  const enrolled = await enrollSupplierSigningKey(
    db,
    { supplierId, ownerId, challengeId: ch.challengeId, publicKeyPem: pair.publicKeyPem, proofOfPossessionSig: pop },
    clock,
  );
  assert.equal(enrolled.ok, true);

  const payload: CanonicalQuotePayload = {
    domain: QUOTE_SHIELD_DOMAIN,
    procurement_id: procurementId,
    supplier_id: supplierId,
    revision_number: 1,
    items: [{ description: "Guest kit", quantity: 100, unit_price_lkr: "700.00", line_total_lkr: "70000.00" }],
    total_lkr: "70000.00",
    delivery_days: 5,
    payee_address: PAYEE_A,
    issued_at: clock.toISOString(),
    valid_until: new Date(clock.getTime() + 48 * 60 * 60 * 1000).toISOString(),
    nonce: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
  };
  const signed = signCanonicalQuote(payload, pair.privateKeyPem, pair.keyId);
  const postRes = await server.inject({
    method: "POST",
    url: "/api/quotes",
    headers,
    payload: {
      procurement_id: procurementId,
      supplier_id: supplierId,
      amount_lkr: "70000.00",
      quote_data: { item: "Guest kit", quantity: 100, supplier_name: "Supplier A", quote_shield: signed.envelope },
    },
  });
  assert.equal(postRes.statusCode, 201);
  return { quoteId: postRes.json().id as string, quoteHash: signed.quoteHash, keyId: pair.keyId };
}

describe("Connected Owner-Controlled AI Procurement Workflow (WF-01..WF-05)", () => {
  test("WF-01: full 14-step workflow progresses start -> AWAITING_OWNER_APPROVAL -> approve -> SETTLEMENT_PREPARED idempotently with append-only events", async () => {
    const server = app();
    const headers = await loginOwner(server);
    const { quoteId, quoteHash } = await seedSignedQuote(server, headers);

    // 1. Start workflow -> runs Steps 1-9 and pauses at AWAITING_OWNER_APPROVAL
    const start1 = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "start", idempotency_key: "wf-start-1" },
    });
    assert.equal(start1.statusCode, 200);
    const wf1 = start1.json().workflow;
    assert.equal(
      wf1.status,
      "AWAITING_OWNER_APPROVAL",
      `Unexpected status: step=${wf1.current_step} err=${wf1.last_error}`,
    );
    assert.equal(wf1.current_step, "OWNER_REVIEW");
    assert.equal(wf1.selected_quote_id, quoteId);
    assert.equal(wf1.selected_quote_revision, 1);
    assert.equal(wf1.selected_quote_hash, quoteHash);
    assert.equal(wf1.selected_amount_lkr, "70000.00");
    assert.equal(wf1.selected_recipient, PAYEE_A);
    assert.ok(wf1.reservation_id);
    assert.equal(wf1.escrow_action_id, null);

    // 2. Duplicate start is idempotent (no duplicate reservations or events)
    const eventCountAfterStart = wf1.events.length;
    const start2 = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "start", idempotency_key: "wf-start-1" },
    });
    assert.equal(start2.statusCode, 200);
    assert.equal(start2.json().workflow.id, wf1.id);
    assert.equal(start2.json().workflow.events.length, eventCountAfterStart);

    // 3. GET /api/procurements/:id exposes persisted workflow state
    const getRes = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().workflow.status, "AWAITING_OWNER_APPROVAL");

    // 4. Owner explicitly approves exact bound proposal -> runs Steps 11-14
    const approve1 = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: {
        action: "approve",
        quote_id: quoteId,
        expected_quote_revision: 1,
        expected_quote_hash: quoteHash,
        expected_amount_lkr: "70000.00",
        expected_recipient: PAYEE_A,
      },
    });
    assert.equal(approve1.statusCode, 200);
    const wfApproved = approve1.json().workflow;
    assert.equal(wfApproved.status, "SETTLEMENT_PREPARED");
    assert.ok(wfApproved.escrow_action_id);

    // 5. Duplicate approve is idempotent (same escrow_action_id, zero duplicate actions)
    const approve2 = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "approve" },
    });
    assert.equal(approve2.statusCode, 200);
    assert.equal(approve2.json().workflow.escrow_action_id, wfApproved.escrow_action_id);

    // 6. Append-only DB trigger blocks UPDATE and DELETE on procurement_workflow_events
    await db.query("SAVEPOINT sp_wf_ev_mut");
    await assert.rejects(
      () => db.query("UPDATE procurement_workflow_events SET status = 'FAILED' WHERE workflow_id = $1", [wf1.id]),
      /immutable and append-only/,
    );
    await db.query("ROLLBACK TO SAVEPOINT sp_wf_ev_mut");
  });

  test("WF-02: rejects unauthenticated callers, agent bearer tokens (cannot self-approve), and cross-owner probes", async () => {
    const server = app();
    // No auth -> 401
    const noAuth = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      payload: { action: "start" },
    });
    assert.equal(noAuth.statusCode, 401);

    // Agent bearer credential -> 401 (agents can never start or approve owner workflow)
    const agentAttempt = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers: { authorization: `Bearer ${agentToken}` },
      payload: { action: "approve" },
    });
    assert.equal(agentAttempt.statusCode, 401);

    // Cross-owner -> 404
    const otherServer = app({ ownerId: otherOwnerId });
    const otherHeaders = await loginOwner(otherServer);
    const crossOwner = await otherServer.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers: otherHeaders,
      payload: { action: "start" },
    });
    assert.equal(crossOwner.statusCode, 404);
  });

  test("WF-03: rejects tampered approval binding and blocks approval if supplier key is revoked after proposal", async () => {
    const server = app();
    const headers = await loginOwner(server);
    const { quoteId, quoteHash, keyId } = await seedSignedQuote(server, headers);

    const started = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "start" },
    });
    assert.equal(started.json().workflow.status, "AWAITING_OWNER_APPROVAL");

    // Tampered hash binding -> 409
    const badHash = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "approve", quote_id: quoteId, expected_quote_hash: "f".repeat(64) },
    });
    assert.equal(badHash.statusCode, 409);
    assert.equal(badHash.json().error, "QUOTE_HASH_MISMATCH");

    // Revoke supplier key BEFORE owner approves -> 409 QUOTESHIELD_VERIFICATION_FAILED
    await revokeSupplierSigningKey(db, { supplierId, keyId, reason: "Compromised before approval" }, clock);
    const afterRevoke = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "approve", quote_id: quoteId, expected_quote_hash: quoteHash },
    });
    assert.equal(afterRevoke.statusCode, 409);
    assert.equal(afterRevoke.json().error, "QUOTESHIELD_VERIFICATION_FAILED");
  });

  test("WF-04: owner rejection releases reserved budget cleanly and prevents execution", async () => {
    const server = app();
    const headers = await loginOwner(server);
    await seedSignedQuote(server, headers);

    const started = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "start" },
    });
    const resId = started.json().workflow.reservation_id as string;
    assert.ok(resId);

    const rejected = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "reject", reason: "Owner prefers lower bid" },
    });
    assert.equal(rejected.statusCode, 200);
    assert.equal(rejected.json().workflow.status, "REJECTED");

    const resRow = (await db.query("SELECT status FROM budget_reservations WHERE id = $1", [resId])).rows[0]!;
    assert.equal(resRow.status, "RELEASED");
  });

  test("WF-05: step timeout / partial failure preserves audit history and recovers safely on retry", async () => {
    let shouldFail = true;
    const server = app({
      workflowBeforeStep: async (step) => {
        if (shouldFail && step === "FINANCE_EVALUATE") {
          throw new Error("STEP_TIMEOUT: FINANCE_EVALUATE exceeded 15000ms");
        }
      },
    });
    const headers = await loginOwner(server);
    await seedSignedQuote(server, headers);

    const failedRun = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "start" },
    });
    assert.equal(failedRun.statusCode, 200);
    const wfFailed = failedRun.json().workflow;
    assert.equal(wfFailed.status, "FAILED");
    assert.equal(wfFailed.current_step, "FINANCE_EVALUATE");
    assert.ok(wfFailed.events.length >= 6, "Prior step audit history must be preserved");

    // Clear fault and retry -> recovers cleanly to AWAITING_OWNER_APPROVAL with prior audit events preserved
    shouldFail = false;
    const recovered = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/workflow`,
      headers,
      payload: { action: "retry" },
    });
    assert.equal(recovered.statusCode, 200);
    const wfRecovered = recovered.json().workflow;
    assert.equal(wfRecovered.status, "AWAITING_OWNER_APPROVAL");
    assert.ok(wfRecovered.events.some((e: { status: string }) => e.status === "FAILED"));
    assert.ok(wfRecovered.events.some((e: { status: string }) => e.status === "RETRIED"));
  });
});
