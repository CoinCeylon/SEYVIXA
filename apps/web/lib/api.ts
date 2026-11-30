// apps/web/lib/api.ts — Gateway API Client & Fallback Provider (T9.9, T9.10)
// Integrates Screen 1 with gateway API endpoints while preserving resilient mock fallbacks.

import {
  createApiClient,
  ApiError,
  procurementDetailResponseSchema,
  type ApiClient,
  type ApiClientOptions,
  type CreateProcurementRequest,
  type CreateQuoteRequest,
  type ProcurementDetailResponse,
  type Procurement,
} from "@seyvixa/shared";

import mockProcurement from "../mocks/procurement.json" with { type: "json" };
import mockQuotes from "../mocks/quotes.json" with { type: "json" };
import mockAgents from "../mocks/agents.json" with { type: "json" };
import mockGrants from "../mocks/grants.json" with { type: "json" };
import mockDecisions from "../mocks/decisions.json" with { type: "json" };
import mockBudget from "../mocks/budget.json" with { type: "json" };

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "";

export const defaultApiClient: ApiClient = createApiClient({
  baseUrl: API_BASE_URL,
});

export { createApiClient, ApiError };
export type {
  ApiClient,
  ApiClientOptions,
  CreateProcurementRequest,
  CreateQuoteRequest,
  ProcurementDetailResponse,
  Procurement,
};

/**
 * Generates a compliant mock ProcurementDetailResponse using local mock fixtures.
 */
export function getMockProcurementDetail(procurementId?: string): ProcurementDetailResponse {
  const currentProcurement: Procurement = {
    ...mockProcurement,
    id: procurementId ?? mockProcurement.id,
    status: (mockProcurement.status as "open" | "closed") ?? "open",
  };

  const currentQuotes = mockQuotes.map((q) => ({
    ...q,
    procurement_id: currentProcurement.id,
  }));

  const currentDecisions = mockDecisions.map((d) => ({
    ...d,
    procurement_id: currentProcurement.id,
  })) as ProcurementDetailResponse["decision_log"];

  const permissions = mockGrants.map((g) => {
    const agent = mockAgents.find((a) => a.id === g.agent_id);
    return {
      grant_id: g.id,
      agent_id: g.agent_id,
      agent_name: agent?.name ?? "Autonomous Agent",
      agent_status: agent?.status ?? "active",
      scopes: g.scopes,
      spend_limit: g.spend_limit,
      expires_at: g.expires_at,
      revoked_at: g.revoked_at,
    };
  });

  const detail: ProcurementDetailResponse = {
    procurement: currentProcurement,
    quotes: currentQuotes,
    permissions,
    decision_log: currentDecisions,
    budget: {
      ...mockBudget,
      procurement_id: currentProcurement.id,
      reservations: mockBudget.reservations.map((r) => ({
        ...r,
        status: r.status as "RESERVED" | "COMMITTED" | "RELEASED",
        procurement_id: currentProcurement.id,
      })),
    },
  };

  return procurementDetailResponseSchema.parse(detail);
}

/**
 * Attempts to fetch procurement details from the real gateway API, falling back to mock fixtures if offline/unreachable.
 */
export async function fetchProcurementWithFallback(
  id: string,
  client: ApiClient = defaultApiClient
): Promise<{ data: ProcurementDetailResponse; source: "api" | "mock"; error?: string }> {
  try {
    const data = await client.getProcurement(id);
    return { data, source: "api" };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const mock = getMockProcurementDetail(id);
    return { data: mock, source: "mock", error: message };
  }
}

/**
 * Attempts to submit a new procurement via the real gateway API, falling back to mock memory if offline/unreachable.
 */
export async function createProcurementWithFallback(
  payload: CreateProcurementRequest,
  client: ApiClient = defaultApiClient
): Promise<{ data: Procurement; source: "api" | "mock"; error?: string }> {
  try {
    const data = await client.createProcurement(payload);
    return { data, source: "api" };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const mockCreated: Procurement = {
      id: `40000000-0000-4000-8000-${Date.now().toString().slice(-12).padStart(12, "0")}`,
      owner_id: "10000000-0000-4000-8000-000000000001",
      description: `Buy ${payload.quantity} ${payload.items}. Deliver by ${payload.deadline}.`,
      budget: Number(payload.budget_lkr).toFixed(2),
      status: "open",
    };
    return { data: mockCreated, source: "mock", error: message };
  }
}
