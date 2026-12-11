// TrustRAG advisory mode: ranks preloaded quotes with no gateway client and no proposal call.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runTrustRagWorkflow } from "./trust-rag.ts";
import type { SupplierQuote } from "./types.ts";

const quote = (id: string, total: string, elig: SupplierQuote["eligibility_status"]): SupplierQuote => ({
  quote_id: `60000000-0000-4000-8000-00000000000${id}`,
  supplier_id: `50000000-0000-4000-8000-00000000000${id}`,
  supplier_name: `Supplier ${id}`,
  item: "Guest kit",
  quantity: 100,
  unit_price_lkr: (Number(total) / 100).toFixed(2),
  total_lkr: total,
  delivery_days: 5,
  notes: "",
  eligibility_status: elig,
});

describe("TrustRAG advisory mode", () => {
  it("ranks without a client, issues no ticket, and skips the ineligible supplier", async () => {
    const res = await runTrustRagWorkflow(
      { client: null },
      {
        procurementId: "40000000-0000-4000-8000-000000000001",
        ownerRequestText: "Buy 100 guest kits for LKR 90000",
        availableBudgetLkr: "90000.00",
        advisoryOnly: true,
        preloadedQuotes: [quote("a", "60000.00", "unknown"), quote("b", "70000.00", "eligible")],
      },
    );
    assert.equal(res.execution_mode, "deterministic_fallback");
    assert.equal(res.ticket, undefined);
    assert.equal(res.action_hash, undefined);
    assert.ok(!("no_proposal" in res.proposal));
    if (!("no_proposal" in res.proposal)) assert.equal(res.proposal.supplier_id, "50000000-0000-4000-8000-00000000000b");
    assert.ok(res.trace.some((t) => /no gateway proposal/i.test(t.detail)));
  });

  it("abstains when no quotes are given and there is no client", async () => {
    const res = await runTrustRagWorkflow(
      { client: null },
      { procurementId: "40000000-0000-4000-8000-000000000001", ownerRequestText: "Buy 100 guest kits", advisoryOnly: true },
    );
    assert.ok("no_proposal" in res.proposal && res.proposal.no_proposal === true);
  });
});
