// apps/web/app/workspace/page.test.ts — Unit tests for Screen 1 Real API integration & states (T9.9, T9.10)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createApiClient,
  createProcurementWithFallback,
  fetchProcurementWithFallback,
  getMockProcurementDetail,
  procurementAgents,
  procurementSourceLabel,
} from "../../lib/api.ts";
import { formatLkr } from "../../lib/format.ts";
import type { SupplierQuoteItem } from "../components/QuoteTable.tsx";
import type { PolicyEventItem } from "../components/AgentFeed.tsx";

describe("T9.9 / T9.10 — Screen 1 Procurement Workspace Integration & States", () => {
  it("DV5: labels stored and mock rows honestly and uses response agent identities", () => {
    const detail = getMockProcurementDetail();
    detail.permissions[0]!.agent_name = "Owner's stored agent";
    assert.equal(procurementAgents(detail)[0]!.name, "Owner's stored agent");
    assert.equal(procurementSourceLabel("api"), "Stored gateway data");
    assert.equal(procurementSourceLabel("mock"), "Mock fixture");
    assert.deepEqual(procurementAgents({ ...detail, permissions: [] }), []);
  });
  it("loads procurement details and feeds QuoteTable and AgentFeed with typed data", async () => {
    const mockDetail = getMockProcurementDetail("40000000-0000-4000-8000-000000000001");
    const mockClient = createApiClient({
      fetch: async () =>
        new Response(JSON.stringify(mockDetail), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const res = await fetchProcurementWithFallback("40000000-0000-4000-8000-000000000001", mockClient);

    assert.equal(res.source, "api");
    assert.equal(res.data.quotes.length, 3);
    assert.equal(res.data.decision_log.length, 4);

    // Verify quote amounts formatted as simulated LKR
    const firstQuote = res.data.quotes[0] as SupplierQuoteItem;
    assert.equal(formatLkr(firstQuote.amount), "LKR 70,000.00");

    // Verify agent feed action formatting and event fields
    const firstEvent = res.data.decision_log[0] as PolicyEventItem;
    assert.equal(firstEvent.action, "SUPPLIER_SEARCH");
    assert.equal(firstEvent.decision, "ALLOW");
    assert.ok(firstEvent.created_at.includes("2026-11-27"));
  });

  it("handles empty quotes and empty decision log gracefully (T9.10 empty states)", async () => {
    const emptyDetail = {
      ...getMockProcurementDetail("40000000-0000-4000-8000-000000000002"),
      quotes: [],
      decision_log: [],
    };

    const mockClient = createApiClient({
      fetch: async () =>
        new Response(JSON.stringify(emptyDetail), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const res = await fetchProcurementWithFallback("40000000-0000-4000-8000-000000000002", mockClient);
    assert.equal(res.source, "api");
    assert.equal(res.data.quotes.length, 0);
    assert.equal(res.data.decision_log.length, 0);
  });

  it("recovers from API network failure using resilient fallback mode (T9.10 error state)", async () => {
    const failingClient = createApiClient({
      fetch: async () => {
        throw new Error("Connection refused (ECONNREFUSED 127.0.0.1:3001)");
      },
    });

    const res = await fetchProcurementWithFallback("40000000-0000-4000-8000-000000000001", failingClient);
    assert.equal(res.source, "mock");
    assert.ok(res.error?.includes("Connection refused"));
    assert.equal(res.data.procurement.id, "40000000-0000-4000-8000-000000000001");
    // Fallback data is available so the workspace continues to render
    assert.equal(res.data.quotes.length, 3);
  });

  it("submits new procurement request to gateway API with verified payload (T9.9)", async () => {
    let capturedPayload: unknown = null;
    const mockClient = createApiClient({
      fetch: async (_url, init) => {
        capturedPayload = JSON.parse(init?.body as string);
        return new Response(
          JSON.stringify({
            id: "40000000-0000-4000-8000-999999999999",
            owner_id: "10000000-0000-4000-8000-000000000001",
            description: "Buy 50 emergency kits. Deliver by 2026-12-15.",
            budget: "60000.00",
            status: "open",
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json" },
          }
        );
      },
    });

    const res = await createProcurementWithFallback(
      {
        items: "emergency kits",
        quantity: 50,
        deadline: "2026-12-15",
        budget_lkr: "60000.00",
      },
      mockClient
    );

    assert.equal(res.source, "api");
    assert.equal(res.data.id, "40000000-0000-4000-8000-999999999999");
    assert.deepEqual(capturedPayload, {
      items: "emergency kits",
      quantity: 50,
      deadline: "2026-12-15",
      budget_lkr: "60000.00",
    });
  });

  it("strictly prohibits ADA and currency conversion in Screen 1 workspace state", () => {
    const detail = getMockProcurementDetail("40000000-0000-4000-8000-000000000001");
    const serialized = JSON.stringify(detail);

    assert.ok(!serialized.toLowerCase().includes('"ada"'));
    assert.ok(!serialized.toLowerCase().includes('"tada"'));
    assert.ok(!serialized.toLowerCase().includes('"lovelace"'));
    assert.ok(!serialized.toLowerCase().includes('"conversion"'));
    assert.ok(!serialized.toLowerCase().includes('"rate"'));
  });
});
