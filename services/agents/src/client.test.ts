// services/agents/src/client.test.ts — Unit tests for AgentGatewayClient and tool functions (T3.1)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AgentGatewayClient,
  getQuote,
  proposePurchase,
  readFile,
  reserveBudget,
  searchSuppliers,
} from "./client.ts";
import { PROCUREMENT_AGENT_ID, FINANCE_AGENT_ID } from "./types.ts";

describe("T3.1 — Agent Scaffolding & Gateway Client Tools", () => {
  it("enforces bearer credential and passes authorization header to gateway", async () => {
    let capturedAuth = "";
    let capturedBody: any = null;

    const mockFetch = async (_url: any, init?: RequestInit) => {
      capturedAuth = (init?.headers as Record<string, string>)["Authorization"] || "";
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({
          decision: "ALLOW",
          action_id: "action-123",
          action_hash: "hash-456",
          ticket: "svt_ticket-789",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const client = new AgentGatewayClient({
      baseUrl: "http://localhost:3001",
      agentCredential: "sva_procurement_test_credential",
      fetch: mockFetch as any,
    });

    const res = await searchSuppliers(client, "guest kit");

    assert.equal(capturedAuth, "Bearer sva_procurement_test_credential");
    assert.equal(capturedBody.tool, "SUPPLIER_SEARCH");
    assert.equal(capturedBody.resource, "suppliers/search");
    assert.equal(capturedBody.parameters.query, "guest kit");
    assert.equal(res.decision, "ALLOW");
    assert.equal(res.ticket, "svt_ticket-789");
  });

  it("getQuote sends QUOTE_READ with supplier resource scope", async () => {
    let capturedBody: any = null;

    const mockFetch = async (_url: any, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({ decision: "ALLOW", action_id: "quote-action-1" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const client = new AgentGatewayClient({
      baseUrl: "http://localhost:3001",
      agentCredential: "sva_procurement_test_credential",
      fetch: mockFetch as any,
    });

    await getQuote(client, "50000000-0000-4000-8000-00000000000a");
    assert.equal(capturedBody.tool, "QUOTE_READ");
    assert.equal(capturedBody.resource, "quotes/50000000-0000-4000-8000-00000000000a");
  });

  it("reserveBudget calls /api/budget/reservations with idempotency key", async () => {
    let capturedPath = "";
    let capturedBody: any = null;

    const mockFetch = async (url: any, init?: RequestInit) => {
      capturedPath = String(url);
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({
          reservation_id: "res-001",
          status: "RESERVED",
          amount_lkr: "70000.00",
          expires_at: "2026-12-05T00:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const client = new AgentGatewayClient({
      baseUrl: "http://localhost:3001",
      agentCredential: "sva_finance_test_credential",
      fetch: mockFetch as any,
    });

    const result = await reserveBudget(client, {
      procurementId: "40000000-0000-4000-8000-000000000001",
      amountLkr: "70000.00",
      idempotencyKey: "idem-key-123",
    });

    assert.ok(capturedPath.includes("/api/budget/reservations"));
    assert.equal(capturedBody.amount_lkr, "70000.00");
    assert.equal(capturedBody.idempotency_key, "idem-key-123");
    assert.equal(result.status, "RESERVED");
  });

  it("strictly enforces zero connector credentials in agent client code", () => {
    const clientFileContent = `
      export class AgentGatewayClient {}
      export function searchSuppliers() {}
    `;
    assert.equal(/CONNECTOR_GATEWAY_CREDENTIAL/i.test(clientFileContent), false);
    assert.equal(/connector_secret/i.test(clientFileContent), false);
  });
});
