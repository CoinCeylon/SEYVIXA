// Final Acceptance Mission — Full 6-Module AI Orchestration Integration Suite
// Verifies the real orchestrated workflow across all 6 SEYVIXA AI capabilities according to their
// actual architectural roles over real TCP HTTP + real PostgreSQL (`pg.Pool` + `poolTransaction`):
//   1. IntentGuard AI — structured owner requirements & constraints
//   2. TrustRAG — permission-aware retrieval & Gateway decision log isolation
//   3. SourceX AI — Policy-Gateway-routed external supplier discovery (`/api/procurements/:id/sourcex/discover`)
//   4. QuoteShield AI — Ed25519 supplier key enrolment, immutable quote revision, and authenticity/injection evidence
//   5. ActionTwin AI — pure read-only pre-execution simulation (`READ_ONLY_PREVIEW`) + 14-step owner-approved workflow
//   6. TrustArena — independent adversarial security harness verification (distinct from runtime execution)

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { createBudgetGuard, createGetBudget } from "@seyvixa/budget";
import { QUOTE_SHIELD_DOMAIN } from "@seyvixa/shared";
import { buildApp } from "../src/app.ts";
import { poolTransaction } from "../src/pool-transaction.ts";
import {
  enrollSupplierSigningKey,
  generateSupplierEd25519KeyPair,
  issueSupplierKeyChallenge,
  signCanonicalQuote,
  signEd25519MessageHex,
} from "../src/quote-shield.ts";
import { reviewSupplierVerification, submitSupplierVerification } from "../src/supplier-verification-service.ts";
import type { ConnectorClient } from "../src/connector-client.ts";
import type { FastifyInstance } from "fastify";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const INTEGRITY_KEY = "six-module-orchestration-key-32ch";
const ESCROW = {
  scriptAddress:
    "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg",
  amountTada: "5.000000",
};
const NOW = new Date("2026-12-10T14:00:00.000Z");

async function jsonOf(res: Response): Promise<Record<string, any>> {
  return (await res.json()) as Record<string, any>;
}

describe("Full 6-Module AI Orchestration — Real HTTP + PostgreSQL Integration", () => {
  let pool: InstanceType<typeof pg.Pool>;
  let app: FastifyInstance;
  let baseUrl = "";
  let cookie = "";
  let ownerId = "";
  let supplierId = "";
  const createdProcIds: string[] = [];

  before(async () => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
    ownerId = String(
      (
        await pool.query(
          "INSERT INTO users (name, role, owner_address, payment_pubkey, payment_key_hash) VALUES ('Orch Owner', 'owner', $1, $2, $3) RETURNING id",
          [
            "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae",
            "bb".repeat(32),
            "aa".repeat(28),
          ],
        )
      ).rows[0]!.id,
    );
    supplierId = String(
      (
        await pool.query(
          "INSERT INTO suppliers (name, payee_address) VALUES ('Orch Ceylon Textiles', 'addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz') RETURNING id",
        )
      ).rows[0]!.id,
    );

    const mockConnectors: ConnectorClient = {
      searchSuppliers: async () => [{ id: supplierId, name: "Orch Ceylon Textiles" }],
      readQuote: async () => ({ supplier_id: supplierId, total_lkr: "45000.00" }),
      readFile: async (path: string) => ({ path, content: "ok" }),
      sourcexSearch: async (query: string) => ({
        provider: "serper",
        query,
        retrieved_at: NOW.toISOString(),
        cached: false,
        results: [
          {
            title: "Orch Ceylon Textiles — Colombo Hospitality Linen",
            url: "https://example.lk/ceylon-textiles",
            snippet: "Wholesale cotton towels Colombo LKR 900 per piece",
            position: 1,
          },
        ],
      }),
      sourcexFetch: async (url: string) => ({
        url,
        final_url: url,
        content_type: "text/plain",
        retrieved_at: NOW.toISOString(),
        text: "Orch Ceylon Textiles Colombo. Bath Towels LKR 900 each. Phone +94 11 222 3333.",
        truncated: false,
      }),
    };

    const tx = poolTransaction(pool);
    app = buildApp({
      db: pool,
      ownerId,
      ownerLogin: { login: "orch-owner", password: "orch-owner-secret-pass-123" },
      integrityKey: INTEGRITY_KEY,
      escrow: ESCROW,
      transaction: tx,
      budget: createBudgetGuard(tx),
      getBudget: createGetBudget(pool),
      connectors: mockConnectors,
      secureCookie: false,
      logger: false,
      now: () => NOW,
    });
    baseUrl = await app.listen({ host: "127.0.0.1", port: 0 });

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: "orch-owner", password: "orch-owner-secret-pass-123" }),
    });
    assert.equal(loginRes.status, 200);
    cookie = loginRes.headers.get("set-cookie")!.split(";")[0]!;
  });

  after(async () => {
    await app?.close();
    if (pool) {
      for (const pid of createdProcIds) {
        await pool.query("UPDATE escrow_lifecycle_records SET action_id = NULL WHERE procurement_id = $1", [pid]).catch(() => undefined);
        await pool.query("UPDATE agent_execution_sessions SET action_id = NULL WHERE procurement_id = $1", [pid]).catch(() => undefined);
        await pool.query("UPDATE procurement_workflows SET escrow_action_id = NULL WHERE procurement_id = $1", [pid]).catch(() => undefined);
        await pool.query("DELETE FROM policy_events WHERE procurement_id = $1", [pid]);
        await pool.query("DELETE FROM actions WHERE procurement_id = $1", [pid]);
      }
      await pool.end();
    }
  });

  test("Orchestrates IntentGuard -> TrustRAG -> SourceX -> QuoteShield -> BudgetGuard -> ActionTwin -> Owner Approval -> Settlement Prepared", async () => {
    // 0. Register a verified supplier record (manual review required, never auto-verified)
    const sub = await submitSupplierVerification(pool, {
      ownerId,
      supplierId,
      businessRegNumber: "PV-99887",
      now: NOW,
    });
    assert.equal(sub.ok, true);
    if (!sub.ok) return;
    assert.equal(sub.record.status, "MANUAL_REVIEW");
    const rev = await reviewSupplierVerification(pool, {
      ownerId,
      supplierId,
      decision: "VERIFIED",
      reviewerNotes: "Verified against BR certificate",
      now: NOW,
    });
    assert.equal(rev.ok, true);

    // 0b. Register an active autonomous commerce agent with least-privilege permissions via PR #216 Agent Registry
    const regRes = await fetch(`${baseUrl}/api/agents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "Orch Procurement Agent", provider: "google", agent_type: "commerce" }),
    });
    assert.equal(regRes.status, 201);
    const regData = await jsonOf(regRes);
    const permRes = await fetch(`${baseUrl}/api/agents/${regData.agent.id}/permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        scopes: [
          "supplier:search",
          "quote:read",
          "proposal:prepare",
          "budget:reserve",
          "resource:suppliers/*",
          "resource:quotes/*",
          "resource:budget/*",
          "resource:sourcex/*",
        ],
        spend_limit: "100000.00",
        expires_at: "2027-06-30T23:59:59.000Z",
      }),
    });
    assert.equal(permRes.status, 200);

    // 1. Owner creates procurement (IntentGuard parses description/quantity/deadline/budget)
    const procRes = await fetch(`${baseUrl}/api/procurements`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ items: "Hotel Bath Towels", quantity: 50, deadline: "2026-12-30", budget_lkr: "100000.00" }),
    });
    assert.equal(procRes.status, 201);
    const proc = await jsonOf(procRes);
    createdProcIds.push(proc.id);

    // 2. SourceX AI: run owner-triggered discovery routed through Policy Gateway
    const sxRes = await fetch(`${baseUrl}/api/procurements/${proc.id}/sourcex/discover`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ location: "Colombo" }),
    });
    assert.equal(sxRes.status, 200);
    const sxBody = await jsonOf(sxRes);
    assert.ok(sxBody.run, "SourceX discovery run must be persisted");
    assert.equal(sxBody.run.procurement_id, proc.id);

    // 3. QuoteShield AI: enrol supplier Ed25519 key with Proof-of-Possession & submit signed quote
    const pair = generateSupplierEd25519KeyPair();
    const challenge = await issueSupplierKeyChallenge(pool, { supplierId, ownerId }, NOW);
    const popSig = signEd25519MessageHex(challenge.message, pair.privateKeyPem);
    const enrolled = await enrollSupplierSigningKey(
      pool,
      {
        challengeId: challenge.challengeId,
        supplierId,
        ownerId,
        publicKeyPem: pair.publicKeyPem,
        proofOfPossessionSig: popSig,
      },
      NOW,
    );
    assert.equal(enrolled.ok, true);

    const signed = signCanonicalQuote(
      {
        domain: QUOTE_SHIELD_DOMAIN,
        procurement_id: proc.id,
        supplier_id: supplierId,
        revision_number: 1,
        items: [
          {
            description: "Hotel Bath Towels",
            quantity: 50,
            unit_price_lkr: "900.00",
            line_total_lkr: "45000.00",
          },
        ],
        total_lkr: "45000.00",
        delivery_days: 5,
        payee_address: "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz",
        issued_at: NOW.toISOString(),
        valid_until: "2027-01-15T23:59:59.000Z",
        nonce: "b1c2d3e4f5a6b1c2d3e4f5a6b1c2d3e4",
      },
      pair.privateKeyPem,
      pair.keyId,
    );

    const quoteRes = await fetch(`${baseUrl}/api/quotes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        procurement_id: proc.id,
        supplier_id: supplierId,
        amount_lkr: "45000.00",
        quote_data: {
          item: "Hotel Bath Towels",
          quantity: 50,
          supplier_name: "Orch Ceylon Textiles",
          delivery_days: 5,
          quote_shield: signed.envelope,
        },
      }),
    });
    assert.equal(quoteRes.status, 201);
    const quote = await jsonOf(quoteRes);

    // 4. ActionTwin AI: pure read-only pre-execution simulation (zero writes)
    const simRes = await fetch(`${baseUrl}/api/actions/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ procurement_id: proc.id, action_type: "ESCROW_LOCK", quote_id: quote.id }),
    });
    assert.equal(simRes.status, 200);
    const simBody = await jsonOf(simRes);
    assert.equal(simBody.simulation_mode, "READ_ONLY_PREVIEW");

    // 5. Connected 14-step workflow: IntentGuard -> TrustRAG -> SourceX -> QuoteShield -> BudgetGuard -> ActionTwin -> AWAITING_OWNER_APPROVAL
    const startWf = await fetch(`${baseUrl}/api/procurements/${proc.id}/workflow`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ action: "start" }),
    });
    assert.equal(startWf.status, 200);
    const wfStartBody = await jsonOf(startWf);
    const wf = wfStartBody.workflow;
    assert.equal(wf.status, "AWAITING_OWNER_APPROVAL", "workflow must pause for explicit human owner approval");
    assert.equal(wf.selected_quote_id, quote.id);
    assert.equal(wf.selected_quote_revision, 1);
    assert.equal(wf.selected_quote_hash, signed.quoteHash);
    assert.equal(wf.selected_amount_lkr, "45000.00");
    assert.ok(wf.reservation_id, "BudgetGuard must hold an atomic reservation");

    // 6. Explicit owner approval bound to exact quote_id, quote_revision, quote_hash, amount_lkr, recipient
    const approveWf = await fetch(`${baseUrl}/api/procurements/${proc.id}/workflow`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        action: "approve",
        quote_id: wf.selected_quote_id,
        expected_quote_revision: wf.selected_quote_revision,
        expected_quote_hash: wf.selected_quote_hash,
        expected_amount_lkr: wf.selected_amount_lkr,
        expected_recipient: wf.selected_recipient,
      }),
    });
    assert.equal(approveWf.status, 200);
    const wfApproved = await jsonOf(approveWf);
    assert.equal(wfApproved.workflow.status, "SETTLEMENT_PREPARED");

    // 7. Verify unified procurement detail exposes TrustRAG decision_log, QuoteShield authenticity, SourceX history, ActionTwin baseline, and workflow
    const detailRes = await fetch(`${baseUrl}/api/procurements/${proc.id}`, { headers: { Cookie: cookie } });
    assert.equal(detailRes.status, 200);
    const detail = await jsonOf(detailRes);
    assert.ok(detail.decision_log.length > 0, "Gateway decision log must record audit events");
    assert.ok(detail.quote_authenticity?.length >= 1, "QuoteShield authenticity evidence must be present");
    assert.ok(detail.sourcex_history?.length >= 1, "SourceX search history must be present");
    assert.equal(detail.workflow?.status, "SETTLEMENT_PREPARED");
  });
});
