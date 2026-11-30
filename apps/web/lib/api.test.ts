// apps/web/lib/api.test.ts — Unit tests for Gateway API Client & Fallback Provider (T9.9, T9.10)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createApiClient,
  createProcurementWithFallback,
  fetchProcurementWithFallback,
  fetchSettlementWithFallback,
  getMockProcurementDetail,
  getMockSettlement,
} from "./api.ts";
import { procurementDetailResponseSchema } from "@seyvixa/shared";

describe("T9.9 / T9.10 — Gateway API Client & Resilient Fallback Provider", () => {
  it("getMockProcurementDetail generates schema-valid detail data with simulated LKR budget", () => {
    const detail = getMockProcurementDetail("40000000-0000-4000-8000-000000000001");
    const parsed = procurementDetailResponseSchema.safeParse(detail);

    assert.equal(parsed.success, true);
    assert.equal(detail.procurement.id, "40000000-0000-4000-8000-000000000001");
    assert.equal(detail.quotes.length, 3);
    assert.equal(detail.permissions.length, 2);
    assert.equal(detail.decision_log.length, 4);

    // Guardrail: zero ADA or exchange rate fields in procurement workspace data
    const keys = JSON.stringify(detail);
    assert.ok(!keys.includes('"ada"'));
    assert.ok(!keys.includes('"rate"'));
    assert.ok(!keys.includes('"conversion"'));
  });

  it("fetchProcurementWithFallback succeeds with source: 'api' when client succeeds", async () => {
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
    assert.equal(res.error, undefined);
    assert.equal(res.data.procurement.id, "40000000-0000-4000-8000-000000000001");
  });

  it("fetchProcurementWithFallback falls back to mock with source: 'mock' when network or API fails", async () => {
    const failingClient = createApiClient({
      fetch: async () => {
        throw new Error("Failed to connect to gateway");
      },
    });

    const res = await fetchProcurementWithFallback("40000000-0000-4000-8000-000000000001", failingClient);
    assert.equal(res.source, "mock");
    assert.ok(res.error?.includes("Failed to connect to gateway"));
    assert.equal(res.data.procurement.id, "40000000-0000-4000-8000-000000000001");
    assert.equal(res.data.quotes.length, 3);
  });

  it("createProcurementWithFallback succeeds with source: 'api' when API endpoint returns 201", async () => {
    const createdProc = {
      id: "40000000-0000-4000-8000-111111111111",
      owner_id: "10000000-0000-4000-8000-000000000001",
      description: "Buy 100 guest kits. Deliver by 2026-12-05.",
      budget: "120000.00",
      status: "open",
    };

    const mockClient = createApiClient({
      fetch: async () =>
        new Response(JSON.stringify(createdProc), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const res = await createProcurementWithFallback(
      {
        items: "guest kits",
        quantity: 100,
        deadline: "2026-12-05",
        budget_lkr: "120000.00",
      },
      mockClient
    );

    assert.equal(res.source, "api");
    assert.equal(res.data.id, "40000000-0000-4000-8000-111111111111");
  });

  it("createProcurementWithFallback creates mock procurement when API is offline", async () => {
    const failingClient = createApiClient({
      fetch: async () => {
        throw new Error("API Offline");
      },
    });

    const res = await createProcurementWithFallback(
      {
        items: "emergency supplies",
        quantity: 50,
        deadline: "2026-12-10",
        budget_lkr: "85000.00",
      },
      failingClient
    );

    assert.equal(res.source, "mock");
    assert.ok(res.error?.includes("API Offline"));
    assert.ok(res.data.description.includes("emergency supplies"));
    assert.equal(res.data.budget, "85000.00");
    assert.equal(res.data.status, "open");
  });

  it("getMockSettlement generates valid settlement data with Level 1 Cardano and Level 2 Midnight", () => {
    const s = getMockSettlement("40000000-0000-4000-8000-000000000001");
    assert.equal(s.procurement_id, "40000000-0000-4000-8000-000000000001");
    assert.equal(s.midnight.level, 2);
    assert.equal(s.midnight.is_verified, true);
    assert.equal(s.cardano.level, 1);
    assert.equal(s.cardano.status, "RELEASED");
    assert.equal(s.receipt.verified, true);
  });

  it("fetchSettlementWithFallback succeeds with source: 'api' when API endpoint succeeds", async () => {
    const mockDetail = getMockProcurementDetail("40000000-0000-4000-8000-000000000001");
    const mockClient = createApiClient({
      fetch: async () =>
        new Response(JSON.stringify(mockDetail), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const res = await fetchSettlementWithFallback("40000000-0000-4000-8000-000000000001", mockClient);
    assert.equal(res.source, "api");
    assert.equal(res.data.procurement_id, "40000000-0000-4000-8000-000000000001");
  });

  it("fetchSettlementWithFallback falls back to mock with source: 'mock' when API fails", async () => {
    const failingClient = createApiClient({
      fetch: async () => {
        throw new Error("503 Gateway Unavailable");
      },
    });

    const res = await fetchSettlementWithFallback("40000000-0000-4000-8000-000000000001", failingClient);
    assert.equal(res.source, "mock");
    assert.ok(res.error?.includes("503"));
    assert.equal(res.data.procurement_id, "40000000-0000-4000-8000-000000000001");
  });
});
