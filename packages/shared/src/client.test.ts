// packages/shared/src/client.test.ts — Unit tests for typed API client
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError, createApiClient } from "./client.ts";

describe("T9.9 — Typed Gateway API Client", () => {
  const mockProcurement = {
    id: "40000000-0000-4000-8000-000000000001",
    owner_id: "10000000-0000-4000-8000-000000000001",
    description: "Buy 100 guest kits. Deliver by 2026-12-05.",
    budget: "120000.00",
    status: "open",
  };

  const mockProcurementDetail = {
    procurement: mockProcurement,
    quotes: [
      {
        id: "60000000-0000-4000-8000-00000000000a",
        procurement_id: "40000000-0000-4000-8000-000000000001",
        supplier_id: "50000000-0000-4000-8000-00000000000a",
        amount: "70000.00",
        quote_data: { supplier_name: "Supplier A", item: "Guest kit", quantity: 100 },
      },
    ],
    permissions: [
      {
        grant_id: "30000000-0000-4000-8000-000000000001",
        agent_id: "20000000-0000-4000-8000-000000000001",
        agent_name: "Procurement Agent",
        agent_status: "ACTIVE",
        scopes: ["supplier:search", "quote:read"],
        spend_limit: "120000.00",
        expires_at: "2026-12-31T23:59:59.000Z",
        revoked_at: null,
      },
    ],
    decision_log: [
      {
        id: "70000000-0000-4000-8000-000000000001",
        agent_id: "20000000-0000-4000-8000-000000000001",
        action: "SUPPLIER_SEARCH",
        decision: "ALLOW",
        reason_code: "ALLOW",
        procurement_id: "40000000-0000-4000-8000-000000000001",
        action_id: null,
        resource: "suppliers/*",
        created_at: "2026-11-30T10:01:00.000Z",
      },
    ],
    budget: {
      procurement_id: "40000000-0000-4000-8000-000000000001",
      total_budget_lkr: "120000.00",
      reserved_lkr: "70000.00",
      committed_lkr: "0.00",
      remaining_lkr: "50000.00",
      reservations: [],
    },
  };

  it("creates a procurement request and parses response", async () => {
    let calledUrl = "";
    let calledMethod = "";
    let calledBody = "";

    const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
      calledUrl = url.toString();
      calledMethod = init?.method ?? "GET";
      calledBody = init?.body ? String(init.body) : "";

      return new Response(JSON.stringify(mockProcurement), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    };

    const client = createApiClient({
      baseUrl: "http://localhost:3001",
      fetch: mockFetch as typeof fetch,
    });

    const res = await client.createProcurement({
      items: "guest kits",
      quantity: 100,
      deadline: "2026-12-05",
      budget_lkr: "120000.00",
    });

    assert.equal(calledUrl, "http://localhost:3001/api/procurements");
    assert.equal(calledMethod, "POST");
    assert.equal(
      calledBody,
      JSON.stringify({
        items: "guest kits",
        quantity: 100,
        deadline: "2026-12-05",
        budget_lkr: "120000.00",
      })
    );
    assert.equal(res.id, mockProcurement.id);
    assert.equal(res.budget, "120000.00");
  });

  it("fetches procurement detail with quotes, permissions, decisions, budget", async () => {
    let calledUrl = "";

    const mockFetch = async (url: string | URL | Request) => {
      calledUrl = url.toString();
      return new Response(JSON.stringify(mockProcurementDetail), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const client = createApiClient({
      baseUrl: "http://localhost:3001",
      fetch: mockFetch as typeof fetch,
    });

    const res = await client.getProcurement("40000000-0000-4000-8000-000000000001");

    assert.equal(calledUrl, "http://localhost:3001/api/procurements/40000000-0000-4000-8000-000000000001");
    assert.equal(res.procurement.id, mockProcurement.id);
    assert.equal(res.quotes.length, 1);
    assert.equal(res.permissions.length, 1);
    assert.equal(res.decision_log.length, 1);
  });

  it("throws typed ApiError on 400 or 401 response", async () => {
    const mockFetch = async () => {
      return new Response(JSON.stringify({ error: "UNAUTHENTICATED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    };

    const client = createApiClient({
      baseUrl: "http://localhost:3001",
      fetch: mockFetch as typeof fetch,
    });

    await assert.rejects(
      async () => {
        await client.getProcurement("40000000-0000-4000-8000-000000000001");
      },
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 401);
        assert.equal(err.code, "UNAUTHENTICATED");
        return true;
      }
    );
  });
});
