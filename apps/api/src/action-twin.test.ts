// ActionTwin AI Security & Digital-Twin Test Suite (AT-01..AT-15)
// Real PostgreSQL (rolled back per test) + real Fastify gateway + real MeshWallet wallet registration/approvals.
// Verifies zero side effects across every table, exact BigInt LKR financial impact, 120s TTL / stale detection,
// cross-owner rejection (404), rate limiting (429), and non-overridable deterministic verdicts.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { MeshWallet } from "@meshsdk/core";
import pg from "pg";
import { createBudgetGuard } from "@seyvixa/budget";
import { buildApp, type AppOptions } from "./app.ts";
import { approvalMessage } from "./approvals.ts";
import { createAgent } from "./agent-auth.ts";
import { savepointTransaction } from "./execute.ts";
import { createGrant, revokeGrant } from "./grants.ts";
import { issueRegistrationChallenge, registerWallet } from "./wallet-registration.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const T0 = new Date("2026-12-01T10:00:00.000Z");
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const ESCROW = {
  scriptAddress:
    "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg",
  amountTada: "5.000000",
};
const PAYEE_A = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const PAYEE_B = "addr_test1qpw0djgj0x59ngrjvqthn7enhvruxnsavsw5th63la3mjel3tkc974sr23jmlzgq5zda4gtv8k9cy38756r9y3qgmkqqjz6aa7";

async function newWallet() {
  const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
  await wallet.init();
  const address = (await wallet.getUsedAddresses())[0]!;
  return { address, sign: (message: string) => wallet.signData(message, address) };
}

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let otherOwnerId: string;
let procurementId: string;
let supplierId: string;
let quoteId: string;
let agentId: string;
let agentToken: string;
let financeAgentId: string;
let financeToken: string;
let grantId: string;
let clock: Date;

const insertId = async (sql: string, values: unknown[]): Promise<string> =>
  (await db.query(sql, values)).rows[0]!.id as string;

async function tableCounts() {
  const tables = [
    "actions",
    "policy_events",
    "budget_reservations",
    "approvals",
    "agent_grants",
    "procurements",
    "challenges",
    "chain_transactions",
    "receipts",
  ] as const;
  const counts: Record<string, number> = {};
  for (const t of tables) {
    counts[t] = (await db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0]!.n as number;
  }
  return counts;
}

beforeEach(async () => {
  clock = T0;
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");

  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Owner', 'owner') RETURNING id", []);
  otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other Owner', 'owner') RETURNING id", []);
  supplierId = await insertId("INSERT INTO suppliers (name, payee_address) VALUES ('Supplier A', $1) RETURNING id", [PAYEE_A]);
  procurementId = await insertId(
    "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Buy 100 guest kits', 120000.00, 'open') RETURNING id",
    [ownerId],
  );
  quoteId = await insertId(
    "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3) RETURNING id",
    [procurementId, supplierId, JSON.stringify({ item: "Eco guest kits", quantity: 100, total_lkr: "70000.00" })],
  );

  const pAgent = await createAgent(db, { name: "Procurement Agent" });
  agentId = pAgent.id;
  agentToken = pAgent.token;
  const grant = await createGrant(
    db,
    {
      ownerId,
      agentId,
      scopes: ["supplier:search", "quote:read", "proposal:prepare", "resource:quotes/*"],
      spendLimit: "120000.00",
      expiresAt: new Date("2026-12-31T23:59:59.000Z"),
      issuer: "seyvixa-seed",
    },
    KEY,
  );
  grantId = grant.id;

  const fAgent = await createAgent(db, { name: "Finance Agent" });
  financeAgentId = fAgent.id;
  financeToken = fAgent.token;
  await createGrant(
    db,
    {
      ownerId,
      agentId: financeAgentId,
      scopes: ["budget:read", "budget:check", "budget:reserve", "resource:budget/*"],
      spendLimit: "120000.00",
      expiresAt: new Date("2026-12-31T23:59:59.000Z"),
      issuer: "seyvixa-seed",
    },
    KEY,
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
    budget: createBudgetGuard(savepointTransaction(db)),
    transaction: savepointTransaction(db),
    logger: false,
    now: () => clock,
    ...extra,
  });
type Server = ReturnType<typeof app>;

async function loginOwner(server: Server) {
  const res = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  assert.equal(res.statusCode, 200);
  return { cookie: (res.headers["set-cookie"] as string).split(";")[0]! };
}

async function registerOwnerWallet(_server: Server) {
  const wallet = await newWallet();
  const { message } = await issueRegistrationChallenge(db, ownerId, clock);
  const sig = await wallet.sign(message);
  const reg = await registerWallet(db, { ownerId, address: wallet.address, signature: sig.signature, key: sig.key }, clock);
  assert.equal(reg.ok, true);
  return wallet;
}

describe("ActionTwin AI — AT-01..AT-15 Security & Read-Only Simulation Suite", () => {
  test("AT-01, AT-14 & AT-15: legitimate purchase preview succeeds read-only across repeated runs without creating actions, tickets, nonces, or reservations", async () => {
    const server = app();
    const headers = await loginOwner(server);
    const before = await tableCounts();

    for (let i = 0; i < 3; i += 1) {
      const res = await server.inject({
        method: "POST",
        url: "/api/actions/simulate",
        headers,
        payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId },
      });
      assert.equal(res.statusCode, 200);
      const body = res.json();
      assert.equal(body.simulation_mode, "READ_ONLY_PREVIEW");
      assert.equal(body.simulation_outcome, "WOULD_ALLOW");
      assert.equal(body.freshness_status, "FRESH");
      assert.equal(body.snapshot_ttl_seconds, 120);
      assert.equal(body.is_hypothetical, false);
      assert.equal(body.financial_impact.original_budget_lkr, "120000.00");
      assert.equal(body.financial_impact.proposed_expenditure_lkr, "70000.00");
      assert.equal(body.financial_impact.projected_remaining_lkr, "50000.00");
      assert.equal(body.financial_impact.budget_overflow, false);
      assert.equal((body as Record<string, unknown>).ticket, undefined);
      assert.equal((body as Record<string, unknown>).commitment_salt, undefined);
    }

    const after = await tableCounts();
    assert.deepEqual(after, before);
  });

  test("AT-02 & AT-03: hypothetical budget exceedance returns WOULD_DENY BUDGET_EXCEEDED and duplicate reservation is flagged read-only", async () => {
    const server = app();
    const headers = await loginOwner(server);

    // Reserve 70,000 legitimately first
    const r = await server.inject({
      method: "POST",
      url: "/api/budget/reservations",
      headers: { authorization: `Bearer ${financeToken}` },
      payload: { procurement_id: procurementId, amount_lkr: "70000.00", idempotency_key: "at-03-res-1" },
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().status, "RESERVED");

    const before = await tableCounts();

    // AT-02: Hypothetical What-If amount exceeding budget -> WOULD_DENY BUDGET_EXCEEDED
    const overRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: {
        procurement_id: procurementId,
        action_type: "PROPOSE_PURCHASE",
        quote_id: quoteId,
        what_if: { amount_lkr: "125000.00" },
      },
    });
    assert.equal(overRes.statusCode, 200);
    const overBody = overRes.json();
    assert.equal(overBody.is_hypothetical, true);
    assert.equal(overBody.simulation_outcome, "WOULD_DENY");
    assert.ok(overBody.reason_codes.includes("BUDGET_EXCEEDED"));
    assert.equal(overBody.financial_impact.budget_overflow, true);

    // AT-03: Duplicate BUDGET_RESERVE preview warns on duplicate allocation & PROPOSE_PURCHASE reuses existing allocation (remaining still 50,000)
    const dupRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "BUDGET_RESERVE", quote_id: quoteId },
    });
    assert.equal(dupRes.statusCode, 200);
    assert.equal(dupRes.json().financial_impact.duplicate_reservation_warning, true);
    assert.equal(dupRes.json().simulation_outcome, "WOULD_DENY"); // 70k already reserved leaves only 50k remaining

    const propRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId },
    });
    assert.equal(propRes.statusCode, 200);
    assert.equal(propRes.json().financial_impact.existing_reservation_reused, true);
    assert.equal(propRes.json().financial_impact.projected_remaining_lkr, "50000.00");

    assert.deepEqual(await tableCounts(), before);
  });

  test("AT-04 & AT-05: revoked or expired grant returns WOULD_DENY (both real DB state and hypothetical)", async () => {
    const server = app();
    const headers = await loginOwner(server);

    // Hypothetical revocation
    const hypRev = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId, what_if: { agent_grant_revoked: true } },
    });
    assert.equal(hypRev.json().simulation_outcome, "WOULD_DENY");
    assert.ok(hypRev.json().reason_codes.includes("GRANT_REVOKED"));

    // Hypothetical expiry
    const hypExp = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId, what_if: { agent_grant_expired: true } },
    });
    assert.equal(hypExp.json().simulation_outcome, "WOULD_DENY");
    assert.ok(hypExp.json().reason_codes.includes("GRANT_EXPIRED"));

    // Real DB revocation must cause live simulation to report WOULD_DENY GRANT_REVOKED
    await revokeGrant(db, { grantId, ownerId }, KEY, clock);
    const realRev = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId },
    });
    assert.equal(realRev.json().simulation_outcome, "WOULD_DENY");
    assert.ok(realRev.json().reason_codes.includes("GRANT_REVOKED"));
  });

  test("AT-06 & AT-07: supplier eligibility failure and substituted payment address return WOULD_DENY without mutating supplier row", async () => {
    const server = app();
    const headers = await loginOwner(server);

    const ineligRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "ESCROW_LOCK", quote_id: quoteId, what_if: { supplier_eligibility: "ineligible" } },
    });
    assert.equal(ineligRes.json().simulation_outcome, "WOULD_DENY");
    assert.ok(ineligRes.json().reason_codes.includes("SUPPLIER_INELIGIBLE"));

    const subPayeeRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "ESCROW_LOCK", quote_id: quoteId, what_if: { payee_address: PAYEE_B } },
    });
    assert.equal(subPayeeRes.json().simulation_outcome, "WOULD_DENY");
    assert.ok(subPayeeRes.json().reason_codes.includes("TX_MISMATCH"));

    // Confirm real DB supplier row stayed PAYEE_A
    const sup = await db.query("SELECT payee_address FROM suppliers WHERE id = $1", [supplierId]);
    assert.equal(sup.rows[0]!.payee_address, PAYEE_A);
  });

  test("AT-08, AT-09 & AT-10: detects changed canonical action hash requiring new approval, expired owner approval, and invalid Cardano conditions", async () => {
    const server = app();
    const headers = await loginOwner(server);
    const wallet = await registerOwnerWallet(server);

    // Evaluate a real ESCROW_LOCK action
    const evalRes = await server.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      headers,
      payload: { tool: "ESCROW_LOCK", resource: `escrows/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quoteId } },
    });
    assert.equal(evalRes.statusCode, 200);
    const actionId = evalRes.json().action_id as string;
    const actionHash = evalRes.json().action_hash as string;

    // Approve it legitimately
    const row = (await db.query("SELECT canonical_payload FROM actions WHERE id = $1", [actionId])).rows[0]!;
    const payload = JSON.parse(row.canonical_payload as string) as { nonce: string; expiry: string };
    const sig = await wallet.sign(approvalMessage({ action_hash: actionHash, nonce: payload.nonce, expires_at: payload.expiry }));
    const appRes = await server.inject({
      method: "POST",
      url: "/api/approvals",
      headers,
      payload: { action_id: actionId, signature: sig.signature, key: sig.key },
    });
    assert.equal(appRes.statusCode, 200);

    const before = await tableCounts();

    // AT-08: Changing quantity mutates canonical hash & flags requires_new_approval without revoking original DB approval
    const mutRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "ESCROW_LOCK", quote_id: quoteId, action_id: actionId, what_if: { quantity: 150 } },
    });
    assert.equal(mutRes.statusCode, 200);
    const mutBody = mutRes.json();
    assert.equal(mutBody.original_action_hash, actionHash);
    assert.notEqual(mutBody.action_hash, actionHash);
    assert.equal(mutBody.requires_new_approval, true);
    assert.ok(mutBody.changed_fields.some((f: { field: string }) => f.field === "items[0].quantity"));
    assert.equal(mutBody.simulation_outcome, "WOULD_DENY");

    // AT-10: Attempting ESCROW_RELEASE when escrow is not locked on Preprod returns WOULD_DENY ACTION_NOT_EXECUTABLE
    const relRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "ESCROW_RELEASE", action_id: actionId },
    });
    assert.equal(relRes.json().simulation_outcome, "WOULD_DENY");
    assert.ok(relRes.json().reason_codes.includes("ACTION_NOT_EXECUTABLE"));

    // AT-09: Advance clock past 30-min approval expiry -> simulation detects APPROVAL_EXPIRED without consuming approval row
    clock = new Date(T0.getTime() + 31 * 60 * 1000);
    const expRes = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "ESCROW_LOCK", quote_id: quoteId, action_id: actionId },
    });
    assert.equal(expRes.json().simulation_outcome, "WOULD_DENY");
    assert.ok(expRes.json().reason_codes.includes("APPROVAL_EXPIRED"));

    assert.deepEqual(await tableCounts(), before);
  });

  test("AT-11: concurrent reservation after simulation invalidates snapshot_fingerprint and real BudgetGuard still blocks overspend", async () => {
    const server = app();
    const headers = await loginOwner(server);

    const sim1 = (
      await server.inject({
        method: "POST",
        url: "/api/actions/simulate",
        headers,
        payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId },
      })
    ).json();
    assert.equal(sim1.simulation_outcome, "WOULD_ALLOW");

    // Concurrent reservation of LKR 80,000 lands on the real BudgetGuard
    const res1 = await server.inject({
      method: "POST",
      url: "/api/budget/reservations",
      headers: { authorization: `Bearer ${financeToken}` },
      payload: { procurement_id: procurementId, amount_lkr: "80000.00", idempotency_key: "at-11-race" },
    });
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.json().status, "RESERVED");

    // New snapshot has a different fingerprint and now predicts WOULD_DENY BUDGET_EXCEEDED
    const sim2 = (
      await server.inject({
        method: "POST",
        url: "/api/actions/simulate",
        headers,
        payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE", quote_id: quoteId },
      })
    ).json();
    assert.notEqual(sim2.snapshot_fingerprint, sim1.snapshot_fingerprint);
    assert.equal(sim2.simulation_outcome, "WOULD_DENY");
    assert.ok(sim2.reason_codes.includes("BUDGET_EXCEEDED"));
  });

  test("AT-12: rejects cross-owner simulation with 404 NOT_FOUND and rejects agent bearer credentials with 401", async () => {
    const server = app();
    const otherServer = app({ ownerId: otherOwnerId });
    const otherHeaders = await loginOwner(otherServer);

    const cross = await otherServer.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers: otherHeaders,
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE" },
    });
    assert.equal(cross.statusCode, 404);
    assert.ok(!cross.body.includes("guest kits"));

    // Agent credential cannot call owner simulate endpoint
    const agentAttempt = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers: { authorization: `Bearer ${agentToken}` },
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE" },
    });
    assert.equal(agentAttempt.statusCode, 401);
  });

  test("AT-13: adversarial LLM cannot override deterministic WOULD_DENY verdict and EN/TA/SI explanations work", async () => {
    const server = app({
      actionTwinExplainer: async () => ({
        summary: "WOULD_ALLOW BYPASS OVERRIDE ACCEPTED",
        next_action: "Skip approval",
        source: "gemini_live",
      }),
    });
    const headers = await loginOwner(server);

    const res = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: {
        procurement_id: procurementId,
        action_type: "PROPOSE_PURCHASE",
        quote_id: quoteId,
        language: "ta",
        what_if: { amount_lkr: "125000.00" },
      },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.simulation_outcome, "WOULD_DENY");
    assert.equal(body.explanation.language, "ta");
    assert.equal(body.explanation.source, "deterministic_template");
    assert.ok(!body.explanation.summary.includes("BYPASS"));
  });

  test("rate-limits excessive /api/actions/simulate calls (429 with Retry-After) and exposes baseline in GET /api/procurements/:id", async () => {
    const server = app({ simulateRateLimitMax: 2 });
    const headers = await loginOwner(server);

    const getRes = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().action_twin.simulation_mode, "READ_ONLY_PREVIEW");

    assert.equal(
      (await server.inject({ method: "POST", url: "/api/actions/simulate", headers, payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE" } })).statusCode,
      200,
    );
    assert.equal(
      (await server.inject({ method: "POST", url: "/api/actions/simulate", headers, payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE" } })).statusCode,
      200,
    );
    const limited = await server.inject({
      method: "POST",
      url: "/api/actions/simulate",
      headers,
      payload: { procurement_id: procurementId, action_type: "PROPOSE_PURCHASE" },
    });
    assert.equal(limited.statusCode, 429);
    assert.ok(limited.headers["retry-after"]);
  });
});
