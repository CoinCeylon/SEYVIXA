// services/agents/src/finance-agent.test.ts — Unit tests for Rules-based Finance Agent (T3.3)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AgentGatewayClient } from "./client.ts";
import { FinanceAgent } from "./finance-agent.ts";
import { FINANCE_AGENT_ID } from "./types.ts";

describe("T3.3 — Rules-Based Finance Agent", () => {
  it("rejects non-positive or malformed amounts with INVALID_AMOUNT", async () => {
    const client = new AgentGatewayClient({
      baseUrl: "http://localhost:3001",
      agentCredential: "sva_finance_credential",
      fetch: async () => new Response("{}", { status: 200 }),
    });

    const agent = new FinanceAgent({ client, budgetLimitLkr: 120000 });

    const res1 = await agent.handleReservationRequest({
      procurementId: "40000000-0000-4000-8000-000000000001",
      amountLkr: "-500.00",
      idempotencyKey: "k1",
    });
    assert.equal(res1.decision, "DENY");
    assert.equal(res1.reason_code, "INVALID_AMOUNT");

    const res2 = await agent.handleReservationRequest({
      procurementId: "40000000-0000-4000-8000-000000000001",
      amountLkr: "invalid",
      idempotencyKey: "k2",
    });
    assert.equal(res2.decision, "DENY");
    assert.equal(res2.reason_code, "INVALID_AMOUNT");
  });

  it("deterministically denies amounts exceeding the budget limit with BUDGET_EXCEEDED", async () => {
    const client = new AgentGatewayClient({
      baseUrl: "http://localhost:3001",
      agentCredential: "sva_finance_credential",
      fetch: async () => new Response("{}", { status: 200 }),
    });

    const agent = new FinanceAgent({ client, budgetLimitLkr: 120000 });

    const res = await agent.handleReservationRequest({
      procurementId: "40000000-0000-4000-8000-000000000001",
      amountLkr: "125000.00",
      idempotencyKey: "k3",
    });

    assert.equal(res.agent_id, FINANCE_AGENT_ID);
    assert.equal(res.decision, "DENY");
    assert.equal(res.reason_code, "BUDGET_EXCEEDED");
    assert.ok(res.message.includes("exceeds allocated limit"));
  });

  it("calls gateway and returns ALLOW with reservation ID when within budget limit", async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          reservation_id: "res-uuid-999",
          status: "RESERVED",
          amount_lkr: "70000.00",
          expires_at: "2026-12-05T00:00:00Z",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );

    const client = new AgentGatewayClient({
      baseUrl: "http://localhost:3001",
      agentCredential: "sva_finance_credential",
      fetch: mockFetch as any,
    });

    const agent = new FinanceAgent({ client, budgetLimitLkr: 120000 });

    const res = await agent.handleReservationRequest({
      procurementId: "40000000-0000-4000-8000-000000000001",
      amountLkr: "70000.00",
      idempotencyKey: "k4",
    });

    assert.equal(res.decision, "ALLOW");
    assert.equal(res.reason_code, "APPROVED");
    assert.equal(res.reservation_id, "res-uuid-999");
    assert.ok(res.message.includes("successful"));
  });
});
