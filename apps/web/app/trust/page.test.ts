// apps/web/app/trust/page.test.ts — Unit tests for Screen 2 Trust Centre Real API integration & states (T9.9, T9.10)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createApiClient,
  fetchProcurementWithFallback,
  getMockProcurementDetail,
  procurementAgents,
  procurementSourceLabel,
} from "../../lib/api.ts";
import { formatLkr } from "../../lib/format.ts";
import type { GrantItem } from "../components/PermissionsTable.tsx";
import type { DecisionItem } from "../components/DecisionLog.tsx";
import type { BudgetSummary } from "../components/BudgetGauge.tsx";

describe("T9.9 / T9.10 — Screen 2 Trust & Approval Centre Integration & States", () => {
  it("DV5: uses procurement permissions for names and distinguishes live, mock and absent data", () => {
    const detail = getMockProcurementDetail();
    detail.permissions[0]!.agent_name = "Stored permission name";
    assert.equal(procurementAgents(detail)[0]!.name, "Stored permission name");
    assert.equal(procurementSourceLabel("api"), "Stored gateway data");
    assert.equal(procurementSourceLabel("mock"), "Mock fixture");
    assert.equal(procurementSourceLabel(null), "Data not available");
    assert.deepEqual(procurementAgents(null), []);
  });
  it("loads procurement details and maps permissions, budget, and decision log", async () => {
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
    assert.equal(res.data.permissions.length, 2);
    assert.equal(res.data.decision_log.length, 4);

    // Verify mapped grant item structure
    const mappedGrants: GrantItem[] = res.data.permissions.map((p) => ({
      id: p.grant_id,
      agent_id: p.agent_id,
      owner_id: res.data.procurement.owner_id,
      scopes: p.scopes,
      spend_limit: p.spend_limit,
      expires_at: p.expires_at,
      revoked_at: p.revoked_at,
      agent_name: p.agent_name,
      agent_status: p.agent_status,
    }));

    assert.equal(mappedGrants[0]!.agent_name, "Procurement Agent");
    assert.ok(mappedGrants[0]!.scopes.includes("supplier:search"));
    assert.equal(formatLkr(mappedGrants[0]!.spend_limit), "LKR 120,000.00");

    // Verify decision log mapping
    const firstDecision = res.data.decision_log[0] as DecisionItem;
    assert.equal(firstDecision.action, "SUPPLIER_SEARCH");
    assert.equal(firstDecision.decision, "ALLOW");

    // Verify budget summary mapping
    const budget = res.data.budget as BudgetSummary;
    assert.equal(formatLkr(budget.total_budget_lkr), "LKR 120,000.00");
    assert.equal(formatLkr(budget.reserved_lkr), "LKR 70,000.00");
    assert.equal(formatLkr(budget.remaining_lkr), "LKR 50,000.00");
  });

  it("handles getBudget stub gracefully (D55, T4.3)", async () => {
    const stubDetail = {
      ...getMockProcurementDetail("40000000-0000-4000-8000-000000000001"),
      budget: {
        stub: true as const,
        message: "getBudget (T4.3) is not connected yet",
      },
    };

    const mockClient = createApiClient({
      fetch: async () =>
        new Response(JSON.stringify(stubDetail), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const res = await fetchProcurementWithFallback("40000000-0000-4000-8000-000000000001", mockClient);
    assert.equal(res.source, "api");
    assert.equal("stub" in res.data.budget && res.data.budget.stub, true);
    if ("stub" in res.data.budget) {
      assert.equal(res.data.budget.message, "getBudget (T4.3) is not connected yet");
    }
  });

  it("handles empty permissions, decisions, and reservations (T9.10 empty states)", async () => {
    const emptyDetail = {
      ...getMockProcurementDetail("40000000-0000-4000-8000-000000000002"),
      permissions: [],
      decision_log: [],
      budget: {
        procurement_id: "40000000-0000-4000-8000-000000000002",
        total_budget_lkr: "120000.00",
        reserved_lkr: "0.00",
        committed_lkr: "0.00",
        remaining_lkr: "120000.00",
        reservations: [],
      },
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
    assert.equal(res.data.permissions.length, 0);
    assert.equal(res.data.decision_log.length, 0);
    if (!("stub" in res.data.budget)) {
      assert.equal(res.data.budget.reservations.length, 0);
    }
  });

  it("recovers from API failure with resilient mock fallback (T9.10 error state)", async () => {
    const failingClient = createApiClient({
      fetch: async () => {
        throw new Error("HTTP 502 Bad Gateway");
      },
    });

    const res = await fetchProcurementWithFallback("40000000-0000-4000-8000-000000000001", failingClient);
    assert.equal(res.source, "mock");
    assert.ok(res.error?.includes("502"));
    assert.equal(res.data.permissions.length, 2);
    assert.equal(res.data.decision_log.length, 4);
  });

  it("strictly separates simulated LKR and test ADA across Screen 2 data", () => {
    const detail = getMockProcurementDetail("40000000-0000-4000-8000-000000000001");
    const serialized = JSON.stringify({
      permissions: detail.permissions,
      budget: detail.budget,
      decision_log: detail.decision_log,
    });

    // Invariant: Zero ADA or exchange rate fields in trust centre state
    assert.equal(/ada/i.test(serialized), false, "Trust data must not mention ADA");
    assert.equal(/conversion/i.test(serialized), false, "Trust data must not mention conversion");
    assert.equal(/rate/i.test(serialized), false, "Trust data must not mention rate");
  });
});
