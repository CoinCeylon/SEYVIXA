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

import { withTimeout, GATEWAY_TIMEOUT_MS } from "./gateway-status.ts";
import mockProcurement from "../mocks/procurement.json" with { type: "json" };
import mockQuotes from "../mocks/quotes.json" with { type: "json" };
import mockAgents from "../mocks/agents.json" with { type: "json" };
import mockGrants from "../mocks/grants.json" with { type: "json" };
import mockDecisions from "../mocks/decisions.json" with { type: "json" };
import mockBudget from "../mocks/budget.json" with { type: "json" };
import mockSettlement from "../mocks/settlement.json" with { type: "json" };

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

// DV5 C/D, Blueprint 4.3 and 13: identities come from the same owner-scoped response as the rows.
export function procurementAgents(detail: ProcurementDetailResponse | null) {
  return Array.from(new Map((detail?.permissions ?? []).map((permission) => [permission.agent_id, {
    id: permission.agent_id,
    name: permission.agent_name,
    status: permission.agent_status,
  }])).values());
}

export function procurementSourceLabel(source: "api" | "mock" | null): string {
  return source === "api" ? "Stored gateway data" : source === "mock" ? "Mock fixture" : "Data not available";
}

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
    actions: [],
    settlements: [],
    receipt_id: null,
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

/** Error text for the notice banner. Keeps the HTTP status for ApiError so "401" can be told apart from "offline". */
function gatewayErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message.includes(String(err.status)) ? err.message : `HTTP ${err.status}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Attempts to fetch procurement details from the real gateway API, falling back to mock fixtures if offline/unreachable.
 */
export async function fetchProcurementWithFallback(
  id: string,
  client: ApiClient = defaultApiClient,
  timeoutMs: number = GATEWAY_TIMEOUT_MS
): Promise<{ data: ProcurementDetailResponse; source: "api" | "mock"; error?: string }> {
  try {
    const data = await withTimeout(client.getProcurement(id), timeoutMs);
    return { data, source: "api" };
  } catch (err: unknown) {
    const message = gatewayErrorMessage(err);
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

export interface SettlementData {
  procurement_id: string;
  midnight: {
    level: 1 | 2 | 3;
    fallback_label: string;
    supplier_id: string;
    issuer_ref: string;
    verification_date: string;
    challenge_nonce: string;
    is_verified: boolean;
  };
  cardano: {
    level: 1 | 2 | 3;
    fallback_label: string;
    script_address: string;
    locked_amount_tada: string;
    lock_tx_id: string;
    lock_explorer_url: string;
    release_tx_id: string;
    release_explorer_url: string;
    status: "LOCKED" | "RELEASED" | "REFUNDED";
  };
  receipt: {
    receipt_id: string;
    verified: boolean;
    tampered: boolean;
    key_fingerprint: string;
  };
}

/**
 * Generates compliant mock SettlementData using local mock fixtures.
 */
export function getMockSettlement(procurementId?: string): SettlementData {
  return {
    ...mockSettlement,
    procurement_id: procurementId ?? mockSettlement.procurement_id,
    midnight: {
      ...mockSettlement.midnight,
      level: mockSettlement.midnight.level as 1 | 2 | 3,
    },
    cardano: {
      ...mockSettlement.cardano,
      level: mockSettlement.cardano.level as 1 | 2 | 3,
      status: mockSettlement.cardano.status as "LOCKED" | "RELEASED" | "REFUNDED",
    },
    receipt: {
      ...mockSettlement.receipt,
    },
  };
}

/**
 * Attempts to fetch settlement details via real gateway API, falling back to mock fixtures if offline/unreachable.
 */
export async function fetchSettlementWithFallback(
  id: string,
  client: ApiClient = defaultApiClient,
  timeoutMs: number = GATEWAY_TIMEOUT_MS
): Promise<{ data: ProcurementDetailResponse; source: "api"; error?: never } | { data: SettlementData; source: "mock"; error?: string }> {
  try {
    const data = await withTimeout(client.getProcurement(id), timeoutMs);
    return { data, source: "api" };
  } catch (err: unknown) {
    const message = gatewayErrorMessage(err);
    const mock = getMockSettlement(id);
    return { data: mock, source: "mock", error: message };
  }
}
