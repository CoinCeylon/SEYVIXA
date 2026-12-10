// D79: advisory TrustRAG over stored quotes (no gateway client, no proposal).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runTrustRagAdvisory } from "./trust-rag-advisory.ts";

const S1 = "50000000-0000-4000-8000-00000000000a";
const S2 = "50000000-0000-4000-8000-00000000000b";
const OWNER = "10000000-0000-4000-8000-000000000001";
const PROC = "40000000-0000-4000-8000-000000000001";
const fakeDb = {
  query: async (sql: string) => (/FROM suppliers/.test(sql) ? { rows: [{ name: "Acme" }] } : { rows: [] }),
} as never;

const quote = (id: string, supplier: string, amount: string, extra: Record<string, unknown>) => ({
  id,
  procurement_id: PROC,
  supplier_id: supplier,
  amount,
  quote_data: { item: "Guest kit", quantity: 100, ...extra },
});

describe("runTrustRagAdvisory", () => {
  it("skips incomplete quotes and abstains when none remain", async () => {
    const r = await runTrustRagAdvisory(fakeDb, {
      ownerId: OWNER, procurementId: PROC, description: "Buy 100 guest kits", budgetLkr: "90000.00",
      quotes: [quote("60000000-0000-4000-8000-00000000000a", S1, "60000.00", {})] as never,
    });
    assert.equal(r.status, "NO_PROPOSAL");
    assert.equal(r.quotes_skipped_incomplete, 1);
    assert.equal(r.label, "DETERMINISTIC FALLBACK");
  });

  it("never recommends a supplier whose verification is not VERIFIED (eligibility unknown)", async () => {
    const r = await runTrustRagAdvisory(fakeDb, {
      ownerId: OWNER, procurementId: PROC, description: "Buy 100 guest kits", budgetLkr: "90000.00",
      quotes: [
        quote("60000000-0000-4000-8000-00000000000a", S1, "60000.00", { delivery_days: 3 }),
        quote("60000000-0000-4000-8000-00000000000b", S2, "70000.00", { delivery_days: 5 }),
      ] as never,
    });
    assert.equal(r.recommended_quote_id, null);
    assert.equal(r.quotes_considered, 2);
  });

  const twoQuotes = [
    quote("60000000-0000-4000-8000-00000000000a", S1, "60000.00", { delivery_days: 3 }),
    quote("60000000-0000-4000-8000-00000000000b", S2, "70000.00", { delivery_days: 5 }),
  ];
  const provider = (text: string | null) =>
    ({
      providerName: "mock",
      model: "test-model",
      generateStructured: async () =>
        text === null
          ? { ok: false, code: "HTTP_ERROR", model: "test-model", provider: "mock", message: "down", latencyMs: 1 }
          : { ok: true, text, model: "test-model", provider: "mock", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 }, latencyMs: 1 },
    }) as never;

  it("labels LIVE AI only when the model call succeeded, and the model cannot pick an unverified supplier", async () => {
    const llmText = JSON.stringify({
      supplier_id: S1, quote_id: "60000000-0000-4000-8000-00000000000a", total_lkr: "60000.00",
      delivery_days: 3, eligibility_status: "eligible", rationale: "cheapest",
    });
    const r = await runTrustRagAdvisory(fakeDb, {
      ownerId: OWNER, procurementId: PROC, description: "Buy 100 guest kits", budgetLkr: "90000.00",
      quotes: twoQuotes as never, llmProvider: provider(llmText),
    });
    assert.equal(r.label, "LIVE AI");
    assert.equal(r.model, "test-model");
    assert.equal(r.recommended_quote_id, null); // both suppliers unverified -> gateway-side eligibility wins over the model
  });

  it("falls back and says so when the provider fails", async () => {
    const r = await runTrustRagAdvisory(fakeDb, {
      ownerId: OWNER, procurementId: PROC, description: "Buy 100 guest kits", budgetLkr: "90000.00",
      quotes: twoQuotes as never, llmProvider: provider(null),
    });
    assert.equal(r.label, "DETERMINISTIC FALLBACK");
    assert.equal(r.model, null);
  });
});
