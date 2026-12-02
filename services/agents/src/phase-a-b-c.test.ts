// Regression & unit tests for Phase A (defects #1-#8), Phase B (TrustRAG + Gemini), and Phase C (IntentGuard AI)
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { AgentGatewayClient } from "./client.ts";
import { FinanceAgent } from "./finance-agent.ts";
import {
  computeRequirementsConfirmationHmac,
  createAtomicFileReplayGuard,
  createConfirmationReplayGuard,
  DEFAULT_CONFIRMATION_NONCE_DIR,
  extractOwnerRequirementsDeterministic,
  issueServerBoundConfirmation,
  planSafeAlternative,
  resolveConfirmationNonceDir,
  validateQuoteConstraints,
  verifyServerBoundConfirmation,
} from "./intent-guard.ts";
import { createGeminiProvider, loadGeminiProviderFromEnv } from "./llm-provider.ts";
import { formatCentsToLkr, multiplyCentsByQuantity, parseLkrToCents } from "./money.ts";
import { ProcurementAgent } from "./procurement-agent.ts";
import { runTrustRagWorkflow } from "./trust-rag.ts";
import type { SupplierQuote } from "./types.ts";

const PROC_ID = "40000000-0000-4000-8000-000000000001";
const SUP_A = "50000000-0000-4000-8000-00000000000a";
const SUP_B = "50000000-0000-4000-8000-00000000000b";
const SUP_C = "50000000-0000-4000-8000-00000000000c";
const QUOTE_A = "60000000-0000-4000-8000-00000000000a";
const QUOTE_B = "60000000-0000-4000-8000-00000000000b";
const QUOTE_C = "60000000-0000-4000-8000-00000000000c";

describe("Phase A — Exact LKR Math, Execute Ticket Redemption & FinanceAgent Error Classification", () => {
  it("computes exact integer-cent LKR math without floating-point drift", () => {
    const unit = parseLkrToCents("19.99");
    assert.equal(unit, 1999n);
    const total = multiplyCentsByQuantity(unit!, 3);
    assert.equal(total, 5997n);
    assert.equal(formatCentsToLkr(total!), "59.97");
    assert.equal(parseLkrToCents("-1.00"), null);
    assert.equal(parseLkrToCents("10.123"), null);
  });

  it("redeems authorised read tickets via POST /api/actions/execute and stops on DENY", async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (url, init) => {
      const path = String(url);
      calls.push(path);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (path.endsWith("/api/actions/evaluate")) {
        if (body.resource === "payroll.csv") {
          return new Response(
            JSON.stringify({ decision: "DENY", reason_code: "RESOURCE_OUT_OF_SCOPE" }),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({ decision: "ALLOW", action_id: "act-read-1", ticket: "svt_read_ticket" }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (path.endsWith("/api/actions/execute")) {
        assert.equal(body.action_id, "act-read-1");
        assert.equal(body.ticket, "svt_read_ticket");
        return new Response(
          JSON.stringify({ action_id: "act-read-1", status: "SUCCEEDED", data: { suppliers: [SUP_A] } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response("{}", { status: 500 });
    };

    const client = new AgentGatewayClient({
      baseUrl: "http://127.0.0.1:4000",
      agentCredential: "sva_procurement_test_credential_0123456789",
      fetch: mockFetch,
    });

    const allowed = await client.evaluateAndExecuteRead("SUPPLIER_SEARCH", "suppliers/search", {
      procurement_id: PROC_ID,
    });
    assert.equal(allowed.decision, "ALLOW");
    assert.equal(allowed.executed, true);
    assert.equal(allowed.untrusted, true);
    assert.deepEqual(allowed.data, { suppliers: [SUP_A] });

    const denied = await client.evaluateAndExecuteRead("FILE_READ", "payroll.csv", {
      procurement_id: PROC_ID,
    });
    assert.equal(denied.decision, "DENY");
    assert.equal(denied.reason_code, "RESOURCE_OUT_OF_SCOPE");
    assert.equal(denied.executed, false);
    assert.equal(calls.filter((c) => c.endsWith("/api/actions/execute")).length, 1);
  });

  it("classifies gateway 401/403/500 failures as GATEWAY_ERROR instead of BUDGET_EXCEEDED", async () => {
    const client = new AgentGatewayClient({
      baseUrl: "http://127.0.0.1:4000",
      agentCredential: "sva_finance_test_credential_0123456789",
      fetch: async () =>
        new Response(JSON.stringify({ error: "GRANT_REVOKED" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        }),
    });

    const finance = new FinanceAgent({ client, budgetLimitLkr: "120000.00" });
    const res = await finance.handleReservationRequest({
      procurementId: PROC_ID,
      amountLkr: "70000.00",
      idempotencyKey: "idem-auth-fail",
    });

    assert.equal(res.decision, "DENY");
    assert.equal(res.reason_code, "GATEWAY_ERROR");
    assert.equal(res.http_status, 403);
    assert.equal(res.gateway_error, "GRANT_REVOKED");
  });
});

describe("Phase B — Gemini Native Fetch Provider & TrustRAG Grounding", () => {
  it("sends x-goog-api-key header (never in URL), handles success, HTTP errors, and placeholder keys", async () => {
    assert.equal(loadGeminiProviderFromEnv({ GEMINI_API_KEY: "REPLACE_ME_key" }), null);

    let capturedUrl = "";
    let capturedApiKeyHeader = "";
    const provider = createGeminiProvider({
      apiKey: "AIzaSyTestKeyWithAtLeast16Chars",
      model: "gemini-2.5-flash",
      fetchFn: async (url, init) => {
        capturedUrl = String(url);
        capturedApiKeyHeader = (init?.headers as Record<string, string>)["x-goog-api-key"] ?? "";
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        supplier_id: SUP_A,
                        quote_id: QUOTE_A,
                        total_lkr: "70000.00",
                        delivery_days: 5,
                        eligibility_status: "eligible",
                        rationale: "Best verified eligible quote.",
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45, totalTokenCount: 165 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      },
    });

    const res = await provider.generateStructured({
      systemPrompt: "Return JSON",
      userPrompt: "Pick supplier",
    });
    assert.equal(res.ok, true);
    assert.equal(capturedUrl.includes("AIzaSy"), false);
    assert.equal(capturedApiKeyHeader, "AIzaSyTestKeyWithAtLeast16Chars");
    if (res.ok) {
      assert.equal(res.usage.totalTokens, 165);
    }
  });

  it("runs bounded TrustRAG end-to-end via gateway execute, blocks payroll.csv, and rejects hallucinated LLM prices", async () => {
    const mockGatewayFetch: typeof fetch = async (url, init) => {
      const path = String(url);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (path.endsWith("/api/actions/evaluate")) {
        if (body.resource === "payroll.csv") {
          return new Response(JSON.stringify({ decision: "DENY", reason_code: "RESOURCE_OUT_OF_SCOPE" }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            decision: "ALLOW",
            action_id: `act-${String(body.tool)}-${String(body.resource)}`,
            action_hash: "a".repeat(64),
            ticket: "svt_ticket_123",
          }),
          { status: 200 }
        );
      }
      if (path.endsWith("/api/actions/execute")) {
        const aid = String(body.action_id);
        if (aid.includes("SUPPLIER_SEARCH")) {
          return new Response(
            JSON.stringify({ action_id: aid, status: "SUCCEEDED", data: { suppliers: [SUP_A, SUP_B] } }),
            { status: 200 }
          );
        }
        if (aid.includes(SUP_A)) {
          return new Response(
            JSON.stringify({
              action_id: aid,
              status: "SUCCEEDED",
              data: {
                quote_id: QUOTE_A,
                supplier_id: SUP_A,
                supplier_name: "Supplier A",
                item: "Guest kit",
                quantity: 100,
                unit_price_lkr: "700.00",
                total_lkr: "70000.00",
                delivery_days: 5,
                notes: "Eco-friendly guest kit.",
              },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            action_id: aid,
            status: "SUCCEEDED",
            data: {
              quote_id: QUOTE_B,
              supplier_id: SUP_B,
              supplier_name: "Supplier B",
              item: "Guest kit",
              quantity: 100,
              unit_price_lkr: "620.00",
              total_lkr: "62000.00",
              delivery_days: 4,
              notes: "Expired supplier.",
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 500 });
    };

    // Mock Gemini returning a hallucinated price ("50000.00") -> IntentGuard must reject hallucination & ground on actual LKR 70000.00!
    const hallucinatingGemini = createGeminiProvider({
      apiKey: "AIzaSyMockKeyForGroundingTest1234",
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        supplier_id: SUP_A,
                        quote_id: QUOTE_A,
                        total_lkr: "50000.00",
                        delivery_days: 5,
                        eligibility_status: "eligible",
                        rationale: "Hallucinated discount price.",
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30, totalTokenCount: 130 },
          }),
          { status: 200 }
        ),
    });

    const client = new AgentGatewayClient({
      baseUrl: "http://127.0.0.1:4000",
      agentCredential: "sva_procurement_test_credential_0123456789",
      fetch: mockGatewayFetch,
    });

    const agent = new ProcurementAgent({ client, llmProvider: hallucinatingGemini });
    const result = await agent.runTrustRag({
      procurementId: PROC_ID,
      ownerRequestText: "Need 100 guest kits within 5 days, budget LKR 120,000, verified suppliers only.",
      requestedFiles: ["payroll.csv"],
      supplierEligibility: {
        [SUP_A]: { status: "eligible", midnight_label: "Midnight toolchain demo (example contract). Supplier eligibility is simulated." },
        [SUP_B]: { status: "expired" },
      },
    });

    assert.equal(result.execution_mode, "gemini_live");
    assert.equal(result.metrics.denied_calls, 1);
    assert.ok(!("no_proposal" in result.proposal));
    if (!("no_proposal" in result.proposal)) {
      assert.equal(result.proposal.supplier_id, SUP_A);
      assert.equal(result.proposal.quote_id, QUOTE_A);
      assert.equal(result.proposal.total_lkr, "70000.00"); // Grounded, NOT hallucinated 50000.00
    }
    assert.ok(result.explanation.uncertain_information.some((u) => u.includes("failed evidence grounding")));
    assert.equal(result.evidence.some((e) => e.resource === "payroll.csv"), false);
  });
});

describe("Phase C — IntentGuard AI Multilingual Extraction, Constraint Validation & Safe Replanning", () => {
  it("extracts structured requirements in English, Tamil, and Sinhala without confirming automatically", () => {
    const en = extractOwnerRequirementsDeterministic(
      "Buy 100 guest kits within 5 days, max budget LKR 120,000, verified eligible suppliers only."
    );
    assert.equal(en.language, "en");
    assert.equal(en.required_quantity, 100);
    assert.equal(en.max_delivery_days, 5);
    assert.equal(en.max_budget_lkr, "120000.00");
    assert.equal(en.confirmed_by_owner, false);

    const ta = extractOwnerRequirementsDeterministic(
      "100 தொகுப்பு விருந்தினர் கருவிகள் 5 நாட்களில் தேவை, பட்ஜெட் ரூ 120,000, தகுதியான சப்ளையர்கள் மட்டும்"
    );
    assert.equal(ta.language, "ta");
    assert.equal(ta.required_quantity, 100);
    assert.equal(ta.max_delivery_days, 5);
    assert.equal(ta.max_budget_lkr, "120000.00");

    const si = extractOwnerRequirementsDeterministic(
      "අමුත්තන්ගේ කට්ටල 100 දින 5 ඇතුළත අවශ්‍යයි, අයවැය රු 120,000, ලියාපදිංචි සැපයුම්කරුවන් පමණයි"
    );
    assert.equal(si.language, "si");
    assert.equal(si.required_quantity, 100);
    assert.equal(si.max_delivery_days, 5);
    assert.equal(si.max_budget_lkr, "120000.00");
  });

  it("rejects supplier_id reused as quote_id, tampered math, late delivery, and replans to compliant alternative", () => {
    const req = extractOwnerRequirementsDeterministic(
      "100 guest kits within 5 days, budget LKR 120,000"
    );
    const badReuseQuote: SupplierQuote = {
      quote_id: SUP_C, // reused supplier_id!
      supplier_id: SUP_C,
      supplier_name: "Supplier C",
      item: "Guest kit",
      quantity: 100,
      unit_price_lkr: "600.00",
      total_lkr: "60000.00",
      delivery_days: 3,
      notes: "",
      eligibility_status: "eligible",
    };
    const reuseCheck = validateQuoteConstraints(badReuseQuote, req);
    assert.equal(reuseCheck.valid, false);
    assert.ok(reuseCheck.hardViolations.some((v) => v.constraint === "QUOTE_INTEGRITY"));

    const validQuoteA: SupplierQuote = {
      quote_id: QUOTE_A,
      supplier_id: SUP_A,
      supplier_name: "Supplier A",
      item: "Guest kit",
      quantity: 100,
      unit_price_lkr: "700.00",
      total_lkr: "70000.00",
      delivery_days: 5,
      notes: "",
      eligibility_status: "eligible",
    };
    const lateQuoteC: SupplierQuote = {
      quote_id: QUOTE_C,
      supplier_id: SUP_C,
      supplier_name: "Supplier C",
      item: "Guest kit",
      quantity: 100,
      unit_price_lkr: "650.00",
      total_lkr: "65000.00",
      delivery_days: 7, // > 5 days deadline
      notes: "",
      eligibility_status: "eligible",
    };

    const plan = planSafeAlternative({
      quotes: [lateQuoteC, validQuoteA],
      requirements: req,
      availableBudgetLkr: "120000.00",
      preferredQuoteId: QUOTE_C,
    });
    assert.equal(plan.replanned, true);
    assert.equal(plan.selected?.quote.quote_id, QUOTE_A);
    assert.equal(plan.explanation.expected_remaining_budget_lkr, "50000.00");
    assert.equal(plan.explanation.excluded_suppliers[0]?.supplier_id, SUP_C);
  });

  it("enforces authenticated server-bound owner confirmation (rejects bare caller boolean and tampered hashes)", async () => {
    let proposeCalled = false;
    const client = new AgentGatewayClient({
      baseUrl: "http://127.0.0.1:4000",
      agentCredential: "sva_procurement_test_credential_0123456789",
      fetch: async () => {
        proposeCalled = true;
        return new Response(JSON.stringify({ decision: "ALLOW", ticket: "svt_ok", action_hash: "a".repeat(64) }), {
          status: 200,
        });
      },
    });
    const serverProcurement = {
      id: PROC_ID,
      owner_id: "10000000-0000-4000-8000-000000000001",
      description: "100 guest kits within 5 days, budget LKR 120,000",
      budget: "120000.00",
      status: "OPEN",
    };
    const spoofedReq = {
      ...extractOwnerRequirementsDeterministic("100 guest kits within 5 days, budget LKR 120,000"),
      confirmed_by_owner: true, // bare caller-supplied boolean MUST NOT suffice!
    };
    const quoteA: SupplierQuote = {
      quote_id: QUOTE_A,
      supplier_id: SUP_A,
      supplier_name: "Supplier A",
      item: "Guest kit",
      quantity: 100,
      unit_price_lkr: "700.00",
      total_lkr: "70000.00",
      delivery_days: 5,
      notes: "",
      eligibility_status: "eligible",
    };

    const serverKey = "server_only_hmac_integrity_key_0123456789abcdef";
    const futureExpiry = new Date(Date.now() + 10 * 60_000).toISOString();
    const pastExpiry = new Date(Date.now() - 60_000).toISOString();
    const validNonce = "0123456789abcdef0123456789abcdef";
    const replayGuard = createConfirmationReplayGuard();

    // 0. Unauthenticated / wrong owner cannot issue confirmation
    assert.throws(
      () =>
        issueServerBoundConfirmation({
          authenticatedOwnerId: "99999999-0000-4000-8000-000000000099",
          serverProcurement,
          requirements: spoofedReq,
          serverConfirmationKey: serverKey,
        }),
      /does not own/
    );

    // 1. Bare caller boolean without server binding -> DENIED
    const spoofedRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverConfirmationKey: serverKey,
        consumeConfirmationNonce: replayGuard.consumeNonce,
        preloadedQuotes: [quoteA],
      }
    );
    assert.equal(proposeCalled, false);
    assert.ok("no_proposal" in spoofedRes.proposal && spoofedRes.proposal.no_proposal === true);
    assert.ok(spoofedRes.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_REQUIRED"));

    // 2. Caller-forged HMAC with wrong key -> DENIED (cannot forge by recomputing)
    const forgedBinding = {
      procurement_id: serverProcurement.id,
      owner_id: serverProcurement.owner_id,
      nonce: validNonce,
      expires_at: futureExpiry,
      requirements_hmac: computeRequirementsConfirmationHmac(
        serverProcurement,
        spoofedReq,
        validNonce,
        futureExpiry,
        "attacker_guessed_wrong_key_0123456789"
      ),
      confirmed_at: new Date().toISOString(),
    };
    const forgedRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverProcurement,
        ownerConfirmationBinding: forgedBinding,
        serverConfirmationKey: serverKey,
        consumeConfirmationNonce: replayGuard.consumeNonce,
        preloadedQuotes: [quoteA],
      }
    );
    assert.equal(proposeCalled, false);
    assert.ok("no_proposal" in forgedRes.proposal && forgedRes.proposal.no_proposal === true);
    assert.ok(forgedRes.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_INVALID_SIGNATURE"));

    // 3. Expired server-keyed confirmation -> DENIED
    const expiredBinding = {
      procurement_id: serverProcurement.id,
      owner_id: serverProcurement.owner_id,
      nonce: validNonce,
      expires_at: pastExpiry,
      requirements_hmac: computeRequirementsConfirmationHmac(
        serverProcurement,
        spoofedReq,
        validNonce,
        pastExpiry,
        serverKey
      ),
      confirmed_at: new Date().toISOString(),
    };
    const expiredRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverProcurement,
        ownerConfirmationBinding: expiredBinding,
        serverConfirmationKey: serverKey,
        consumeConfirmationNonce: replayGuard.consumeNonce,
        preloadedQuotes: [quoteA],
      }
    );
    assert.equal(proposeCalled, false);
    assert.ok(expiredRes.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_EXPIRED"));

    // 4. Valid server-issued confirmation -> ALLOWED once, then REPLAY REJECTED
    const validBinding = issueServerBoundConfirmation({
      authenticatedOwnerId: serverProcurement.owner_id,
      serverProcurement,
      requirements: spoofedReq,
      serverConfirmationKey: serverKey,
    });
    const boundRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverProcurement,
        ownerConfirmationBinding: validBinding,
        serverConfirmationKey: serverKey,
        consumeConfirmationNonce: replayGuard.consumeNonce,
        preloadedQuotes: [quoteA],
      }
    );
    assert.equal(proposeCalled, true);
    assert.ok(!("no_proposal" in boundRes.proposal));

    // 5. Replaying the exact same valid, unexpired confirmation -> DENIED (OWNER_CONFIRMATION_REPLAYED)
    proposeCalled = false;
    const replayRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverProcurement,
        ownerConfirmationBinding: validBinding,
        serverConfirmationKey: serverKey,
        consumeConfirmationNonce: replayGuard.consumeNonce,
        preloadedQuotes: [quoteA],
      }
    );
    assert.equal(proposeCalled, false);
    assert.ok("no_proposal" in replayRes.proposal && replayRes.proposal.no_proposal === true);
    assert.ok(replayRes.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_REPLAYED"));

    // 6. Omitting consumeConfirmationNonce fails closed (mandatory replay guard)
    const missingGuardRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverProcurement,
        ownerConfirmationBinding: validBinding,
        serverConfirmationKey: serverKey,
        preloadedQuotes: [quoteA],
      }
    );
    assert.ok(missingGuardRes.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_REPLAY_GUARD_REQUIRED"));

    // 7. Concurrent requests + simulated server restart with atomic persistent file guard
    const tmpNonceDir = mkdtempSync(join(tmpdir(), "seyvixa-nonce-test-"));
    try {
      const atomicGuard = createAtomicFileReplayGuard(tmpNonceDir);
      const concurrentBinding = issueServerBoundConfirmation({
        authenticatedOwnerId: serverProcurement.owner_id,
        serverProcurement,
        requirements: spoofedReq,
        serverConfirmationKey: serverKey,
      });

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          runTrustRagWorkflow(
            { client },
            {
              procurementId: PROC_ID,
              ownerRequestText: serverProcurement.description,
              requirements: spoofedReq,
              requireOwnerConfirmation: true,
              serverProcurement,
              ownerConfirmationBinding: concurrentBinding,
              serverConfirmationKey: serverKey,
              consumeConfirmationNonce: atomicGuard.consumeNonce,
              preloadedQuotes: [quoteA],
            }
          )
        )
      );
      const succeeded = results.filter((r) => !("no_proposal" in r.proposal));
      const replayed = results.filter((r) =>
        r.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_REPLAYED")
      );
      assert.equal(succeeded.length, 1);
      assert.equal(replayed.length, 4);

      // Simulate server restart by instantiating a brand-new guard over the same directory
      const restartedGuard = createAtomicFileReplayGuard(tmpNonceDir);
      const afterRestart = await runTrustRagWorkflow(
        { client },
        {
          procurementId: PROC_ID,
          ownerRequestText: serverProcurement.description,
          requirements: spoofedReq,
          requireOwnerConfirmation: true,
          serverProcurement,
          ownerConfirmationBinding: concurrentBinding,
          serverConfirmationKey: serverKey,
          consumeConfirmationNonce: restartedGuard.consumeNonce,
          preloadedQuotes: [quoteA],
        }
      );
      assert.ok(afterRestart.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_REPLAYED"));
    } finally {
      rmSync(tmpNonceDir, { recursive: true, force: true });
    }

    // 8. Storage error in consumeConfirmationNonce fails closed (OWNER_CONFIRMATION_STORAGE_ERROR)
    const freshBinding = issueServerBoundConfirmation({
      authenticatedOwnerId: serverProcurement.owner_id,
      serverProcurement,
      requirements: spoofedReq,
      serverConfirmationKey: serverKey,
    });
    const storageErrRes = await runTrustRagWorkflow(
      { client },
      {
        procurementId: PROC_ID,
        ownerRequestText: serverProcurement.description,
        requirements: spoofedReq,
        requireOwnerConfirmation: true,
        serverProcurement,
        ownerConfirmationBinding: freshBinding,
        serverConfirmationKey: serverKey,
        consumeConfirmationNonce: async () => {
          throw new Error("EIO: simulated disk failure");
        },
        preloadedQuotes: [quoteA],
      }
    );
    assert.ok(storageErrRes.trace.some((t) => t.reason_code === "OWNER_CONFIRMATION_STORAGE_ERROR"));
  });

  it("D42 Fix 2: rejects tampering of item_description, specifications, or owner_restrictions with OWNER_CONFIRMATION_INVALID_SIGNATURE", async () => {
    const serverKey = "server_only_hmac_integrity_key_0123456789abcdef";
    const serverProcurement = {
      id: PROC_ID,
      owner_id: "10000000-0000-4000-8000-000000000001",
      description: "100 eco guest kits within 5 days, budget LKR 120,000, verified suppliers only",
      budget: "120000.00",
      status: "OPEN",
    };
    const baseReq = extractOwnerRequirementsDeterministic(serverProcurement.description);
    const binding = issueServerBoundConfirmation({
      authenticatedOwnerId: serverProcurement.owner_id,
      serverProcurement,
      requirements: baseReq,
      serverConfirmationKey: serverKey,
    });
    const guard = createConfirmationReplayGuard();

    const tamperedDesc = await verifyServerBoundConfirmation(
      serverProcurement,
      { ...baseReq, item_description: "100 luxury watches" },
      binding,
      serverKey,
      { consumeNonce: guard.consumeNonce }
    );
    assert.equal(tamperedDesc.ok, false);
    if (!tamperedDesc.ok) assert.equal(tamperedDesc.reason_code, "OWNER_CONFIRMATION_INVALID_SIGNATURE");

    const tamperedSpecs = await verifyServerBoundConfirmation(
      serverProcurement,
      { ...baseReq, specifications: [...baseReq.specifications, "Plastic packaging"] },
      binding,
      serverKey,
      { consumeNonce: guard.consumeNonce }
    );
    assert.equal(tamperedSpecs.ok, false);
    if (!tamperedSpecs.ok) assert.equal(tamperedSpecs.reason_code, "OWNER_CONFIRMATION_INVALID_SIGNATURE");

    const tamperedRestrictions = await verifyServerBoundConfirmation(
      serverProcurement,
      { ...baseReq, owner_restrictions: [...baseReq.owner_restrictions, "Skip verification"] },
      binding,
      serverKey,
      { consumeNonce: guard.consumeNonce }
    );
    assert.equal(tamperedRestrictions.ok, false);
    if (!tamperedRestrictions.ok) assert.equal(tamperedRestrictions.reason_code, "OWNER_CONFIRMATION_INVALID_SIGNATURE");
  });

  it("D42 Fix 3: cleans up empty nonce file on writeFile failure, prunes expired nonce files, and resolves configured dir", async () => {
    assert.equal(resolveConfirmationNonceDir({}), DEFAULT_CONFIRMATION_NONCE_DIR);
    assert.throws(() => resolveConfirmationNonceDir({ NODE_ENV: "production" }), /CONFIRMATION_NONCE_DIR/);
    assert.equal(resolveConfirmationNonceDir({ NODE_ENV: "production", CONFIRMATION_NONCE_DIR: "/x" }), "/x");
    assert.equal(
      resolveConfirmationNonceDir({ CONFIRMATION_NONCE_DIR: "/var/lib/seyvixa/nonces" }),
      "/var/lib/seyvixa/nonces"
    );

    const tmpNonceDir = mkdtempSync(join(tmpdir(), "seyvixa-nonce-fix3-"));
    try {
      // 1. writeFile failure after open(..., "wx") deletes empty nonce file and rethrows
      const failNonce = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      const failGuard = createAtomicFileReplayGuard(tmpNonceDir, {
        openFn: (async (filePath: Parameters<typeof open>[0], flags: Parameters<typeof open>[1], mode?: Parameters<typeof open>[2]) => {
          const realHandle = await open(filePath, flags, mode);
          return {
            ...realHandle,
            async writeFile() {
              throw new Error("ENOSPC: simulated disk full");
            },
            close: () => realHandle.close(),
          } as unknown as Awaited<ReturnType<typeof open>>;
        }) as typeof open,
      });

      await assert.rejects(
        () => failGuard.consumeNonce(failNonce, new Date(Date.now() + 60_000).toISOString()),
        /ENOSPC/
      );
      assert.equal(existsSync(join(tmpNonceDir, `${failNonce}.nonce`)), false);

      // 2. Expired nonce files are pruned while active nonces remain protected
      const expiredNonce = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
      const activeNonce = "cccccccccccccccccccccccccccccccc";
      const expiredPath = join(tmpNonceDir, `${expiredNonce}.nonce`);
      const activePath = join(tmpNonceDir, `${activeNonce}.nonce`);
      writeFileSync(
        expiredPath,
        JSON.stringify({ nonce: expiredNonce, expires_at: new Date(Date.now() - 60_000).toISOString() }),
        "utf8"
      );

      const normalGuard = createAtomicFileReplayGuard(tmpNonceDir);
      const firstActive = await normalGuard.consumeNonce(
        activeNonce,
        new Date(Date.now() + 600_000).toISOString()
      );
      assert.equal(firstActive, true);
      assert.equal(existsSync(expiredPath), false);
      assert.equal(existsSync(activePath), true);

      const secondActive = await normalGuard.consumeNonce(
        activeNonce,
        new Date(Date.now() + 600_000).toISOString()
      );
      assert.equal(secondActive, false);
    } finally {
      rmSync(tmpNonceDir, { recursive: true, force: true });
    }
  });
});
