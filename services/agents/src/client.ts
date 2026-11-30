// services/agents/src/client.ts — Agent Gateway Client & Scoped Tool Functions (T3.1, Blueprint §6.3)
// Non-negotiable security rule: Agent code calls ONLY the gateway API using agent credentials.
// A search of agent code must find zero connector credentials or connector bypass paths.

import type { ActionType, GatewayRequest } from "@seyvixa/shared";

export interface AgentClientOptions {
  baseUrl: string;
  agentCredential: string;
  fetch?: typeof globalThis.fetch;
}

export interface GatewayEvaluateResponse {
  decision: "ALLOW" | "DENY" | "APPROVAL_REQUIRED";
  reason_code?: string;
  action_id?: string;
  action_hash?: string;
  ticket?: string;
  ticket_expires_at?: string;
  agent_id?: string;
  requested_resource?: string;
  message?: string;
}

export interface BudgetReservationResponse {
  reservation_id: string;
  status: "RESERVED" | "COMMITTED" | "RELEASED";
  amount_lkr: string;
  expires_at: string;
}

export class AgentGatewayClient {
  private readonly baseUrl: string;
  private readonly agentCredential: string;
  private readonly fetchFn: typeof globalThis.fetch;

  constructor(options: AgentClientOptions) {
    if (!options.agentCredential) {
      throw new Error("AgentGatewayClient requires a valid agent credential");
    }
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.agentCredential = options.agentCredential;
    this.fetchFn = options.fetch ?? globalThis.fetch;
  }

  /**
   * Sends an action evaluation request to the gateway (POST /api/actions/evaluate).
   * Authenticates using the agent's bearer credential.
   */
  async evaluate(
    tool: ActionType,
    resource: string,
    parameters: GatewayRequest["parameters"] = {}
  ): Promise<GatewayEvaluateResponse> {
    const payload: GatewayRequest = {
      tool,
      resource,
      parameters,
    };

    const res = await this.fetchFn(`${this.baseUrl}/api/actions/evaluate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.agentCredential}`,
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json()) as GatewayEvaluateResponse;
    return data;
  }

  /**
   * Sends a budget reservation request to the gateway (POST /api/budget/reservations).
   * Used exclusively by the Finance Agent with `budget:reserve` scope.
   */
  async reserveBudget(params: {
    procurementId: string;
    amountLkr: string;
    idempotencyKey: string;
  }): Promise<{ status: "RESERVED"; data: BudgetReservationResponse } | { status: "REJECTED"; error: string }> {
    const res = await this.fetchFn(`${this.baseUrl}/api/budget/reservations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.agentCredential}`,
      },
      body: JSON.stringify({
        procurement_id: params.procurementId,
        amount_lkr: params.amountLkr,
        idempotency_key: params.idempotencyKey,
      }),
    });

    if (res.status === 200 || res.status === 201) {
      const data = (await res.json()) as BudgetReservationResponse;
      return { status: "RESERVED", data };
    }

    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    return { status: "REJECTED", error: errData.error || `HTTP ${res.status}` };
  }
}

// ---------------------------------------------------------------------------
// Standard Scoped Tool Functions (T3.1, Blueprint §6.3, SEED_SPEC §3.3)
// ---------------------------------------------------------------------------

/**
 * Tool: searchSuppliers
 * Scope required: `supplier:search`, resource: `suppliers/*`
 */
export async function searchSuppliers(
  client: AgentGatewayClient,
  query: string
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("SUPPLIER_SEARCH", "suppliers/search", { query });
}

/**
 * Tool: getQuote
 * Scope required: `quote:read`, resource: `quotes/*`
 */
export async function getQuote(
  client: AgentGatewayClient,
  supplierId: string
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("QUOTE_READ", `quotes/${supplierId}`, { supplier_id: supplierId });
}

/**
 * Tool: readFile
 * Scope required: `file:read`, resource: `quotes/*` or `suppliers/*`
 * Note: `payroll.csv` is NOT in grant and will be DENIED with RESOURCE_OUT_OF_SCOPE.
 */
export async function readFile(
  client: AgentGatewayClient,
  resource: string
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("FILE_READ", resource, {});
}

/**
 * Tool: reserveBudget
 * Scope required: `budget:reserve` (Finance Agent only)
 */
export async function reserveBudget(
  client: AgentGatewayClient,
  params: {
    procurementId: string;
    amountLkr: string;
    idempotencyKey: string;
  }
) {
  return client.reserveBudget(params);
}

/**
 * Tool: proposePurchase
 * Scope required: `proposal:prepare`
 * Note: The model supplies proposal details; the gateway binds the action and returns an execution ticket.
 */
export async function proposePurchase(
  client: AgentGatewayClient,
  params: {
    procurementId: string;
    quoteId: string;
    totalLkr: string;
  }
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("PROPOSE_PURCHASE", `quotes/${params.quoteId}`, {
    procurement_id: params.procurementId,
    quote_id: params.quoteId,
    total_lkr: params.totalLkr,
  });
}
