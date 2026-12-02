// services/agents/src/client.ts — Agent Gateway Client & Scoped Tool Functions (T3.1, Phase A, Blueprint §6.3)
// Non-negotiable security rule: Agent code calls ONLY the gateway API using agent credentials.
// A search of agent code must find zero connector credentials or connector bypass paths.

import type { ActionType, GatewayRequest } from "@seyvixa/shared";
import type { SourceXSearchExecutor } from "./sourcex-planner.ts";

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

export interface GatewayExecuteResponse {
  action_id?: string;
  status: "SUCCEEDED" | "FAILED" | "UNKNOWN" | "DENIED";
  external_ref?: string | null;
  data?: unknown;
  error?: string;
  reason_code?: string;
  untrusted?: boolean;
}

export interface AuthorisedReadResult {
  decision: "ALLOW" | "DENY" | "APPROVAL_REQUIRED";
  reason_code?: string;
  action_id?: string;
  executed: boolean;
  execution_status?: GatewayExecuteResponse["status"];
  data?: unknown;
  untrusted: true;
  message?: string;
}

export interface BudgetReservationResponse {
  reservation_id: string;
  status: "RESERVED" | "COMMITTED" | "RELEASED";
  amount_lkr: string;
  expires_at: string;
}

export type BudgetReservationResult =
  | { status: "RESERVED"; data: BudgetReservationResponse }
  | { status: "REJECTED"; error: string; httpStatus: number; isBudgetExceeded: boolean };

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

    const data = (await res.json().catch(() => ({}))) as Partial<GatewayEvaluateResponse> & {
      error?: string;
    };
    if (!res.ok && data.decision === undefined) {
      return {
        decision: "DENY",
        reason_code: data.reason_code ?? data.error ?? `HTTP_${res.status}`,
        message: data.message ?? `Gateway evaluate failed with HTTP ${res.status}`,
      };
    }
    return data as GatewayEvaluateResponse;
  }

  /**
   * Redeems a single-use execution ticket through the gateway (POST /api/actions/execute).
   * Never sends payload fields; the gateway executes only the immutable stored action.
   */
  async execute(actionId: string, ticket: string): Promise<GatewayExecuteResponse> {
    if (!actionId || !ticket) {
      return {
        status: "DENIED",
        error: "INVALID_REQUEST",
        reason_code: "TICKET_INVALID",
      };
    }

    const res = await this.fetchFn(`${this.baseUrl}/api/actions/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.agentCredential}`,
      },
      body: JSON.stringify({
        action_id: actionId,
        ticket,
      }),
    });

    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        action_id: actionId,
        status: "DENIED",
        error: typeof body.error === "string" ? body.error : `HTTP_${res.status}`,
        reason_code:
          typeof body.reason_code === "string"
            ? body.reason_code
            : typeof body.error === "string"
              ? body.error
              : `HTTP_${res.status}`,
      };
    }

    const status =
      body.status === "SUCCEEDED" || body.status === "FAILED" || body.status === "UNKNOWN"
        ? body.status
        : "UNKNOWN";

    return {
      action_id: typeof body.action_id === "string" ? body.action_id : actionId,
      status,
      external_ref:
        typeof body.external_ref === "string" || body.external_ref === null
          ? (body.external_ref as string | null)
          : null,
      data: body.data,
      untrusted: true,
    };
  }

  /**
   * Full evaluate -> ticket -> execute read path (Phase A Defect #2).
   * Stops immediately on DENY; never attempts bypasses or alternative tools.
   */
  async evaluateAndExecuteRead(
    tool: "SUPPLIER_SEARCH" | "QUOTE_READ" | "FILE_READ",
    resource: string,
    parameters: GatewayRequest["parameters"] = {}
  ): Promise<AuthorisedReadResult> {
    const evalRes = await this.evaluate(tool, resource, parameters);
    if (evalRes.decision !== "ALLOW") {
      return {
        decision: evalRes.decision,
        reason_code: evalRes.reason_code,
        action_id: evalRes.action_id,
        executed: false,
        untrusted: true,
        message: evalRes.message,
      };
    }

    if (!evalRes.action_id || !evalRes.ticket) {
      return {
        decision: "DENY",
        reason_code: "TICKET_MISSING",
        action_id: evalRes.action_id,
        executed: false,
        untrusted: true,
        message: "Gateway ALLOW response did not include an action_id and execution ticket.",
      };
    }

    const execRes = await this.execute(evalRes.action_id, evalRes.ticket);
    if (execRes.status !== "SUCCEEDED") {
      return {
        decision: "DENY",
        reason_code: execRes.reason_code ?? execRes.error ?? `EXEC_${execRes.status}`,
        action_id: evalRes.action_id,
        executed: true,
        execution_status: execRes.status,
        untrusted: true,
        message: `Gateway execute returned ${execRes.status}`,
      };
    }

    return {
      decision: "ALLOW",
      reason_code: "ALLOW",
      action_id: evalRes.action_id,
      executed: true,
      execution_status: "SUCCEEDED",
      data: execRes.data,
      untrusted: true,
    };
  }

  /**
   * Sends a budget reservation request to the gateway (POST /api/budget/reservations).
   * Used exclusively by the Finance Agent with `budget:reserve` scope.
   */
  async reserveBudget(params: {
    procurementId: string;
    amountLkr: string;
    idempotencyKey: string;
  }): Promise<BudgetReservationResult> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}/api/budget/reservations`, {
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
    } catch (err) {
      return {
        status: "REJECTED",
        httpStatus: 0,
        error: err instanceof Error ? err.message : "NETWORK_ERROR",
        isBudgetExceeded: false,
      };
    }

    if (res.status === 200 || res.status === 201) {
      const data = (await res.json()) as BudgetReservationResponse;
      return { status: "RESERVED", data };
    }

    const errData = (await res.json().catch(() => ({}))) as { error?: string; reason_code?: string };
    const code = errData.reason_code || errData.error || `HTTP ${res.status}`;
    const isBudgetExceeded =
      code === "BUDGET_EXCEEDED" ||
      code === "SPEND_LIMIT_EXCEEDED" ||
      (res.status === 409 && !errData.error);
    return {
      status: "REJECTED",
      httpStatus: res.status,
      error: code,
      isBudgetExceeded,
    };
  }
}

// ---------------------------------------------------------------------------
// Standard Scoped Tool Functions (T3.1, Phase A, Blueprint §6.3, SEED_SPEC §3.3)
// ---------------------------------------------------------------------------

/**
 * Tool: searchSuppliers
 * Scope required: `supplier:search`, resource: `suppliers/*`
 */
export async function searchSuppliers(
  client: AgentGatewayClient,
  query: string,
  procurementId?: string
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("SUPPLIER_SEARCH", "suppliers/search", {
    query,
    ...(procurementId ? { procurement_id: procurementId } : {}),
  });
}

/**
 * Tool: getQuote
 * Scope required: `quote:read`, resource: `quotes/*`
 */
export async function getQuote(
  client: AgentGatewayClient,
  supplierId: string,
  procurementId?: string
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("QUOTE_READ", `quotes/${supplierId}`, {
    supplier_id: supplierId,
    ...(procurementId ? { procurement_id: procurementId } : {}),
  });
}

/**
 * Tool: readFile
 * Scope required: `file:read`, resource: `quotes/*` or `suppliers/*`
 * Note: `payroll.csv` is NOT in grant and will be DENIED with RESOURCE_OUT_OF_SCOPE.
 */
export async function readFile(
  client: AgentGatewayClient,
  resource: string,
  procurementId?: string
): Promise<GatewayEvaluateResponse> {
  return client.evaluate("FILE_READ", resource, {
    ...(procurementId ? { procurement_id: procurementId } : {}),
  });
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
): Promise<BudgetReservationResult> {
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

/**
 * Real gateway evaluate -> single-use ticket -> execute adapter for SourceX AI (S3).
 * Every public supplier search and source fetch passes through POST /api/actions/evaluate
 * and POST /api/actions/execute with explicit resource:sourcex/search and resource:sourcex/fetch grants.
 * The agent never holds connector credentials or SERPER_API_KEY.
 */
export function createGatewaySourceXExecutor(
  client: AgentGatewayClient,
  procurementId: string
): SourceXSearchExecutor {
  return {
    async searchPublicSuppliers(query: string) {
      const res = await client.evaluateAndExecuteRead("SUPPLIER_SEARCH", "sourcex/search", {
        procurement_id: procurementId,
        query,
      });
      if (res.decision !== "ALLOW" || !res.executed || !res.data || typeof res.data !== "object") {
        return {
          allowed: false,
          reason_code: res.reason_code ?? "DENIED",
          hits: [],
          retrieved_at: new Date().toISOString(),
          cached: false,
        };
      }
      const envelope = res.data as Record<string, unknown>;
      const data = (
        envelope.kind === "connector_data" && envelope.content && typeof envelope.content === "object"
          ? envelope.content
          : envelope
      ) as {
        results?: Array<{ title: string; link: string; snippet: string }>;
        hits?: Array<{ title: string; link: string; snippet: string }>;
        retrieved_at?: string;
        cached?: boolean;
      };
      const items = Array.isArray(data.results) ? data.results : Array.isArray(data.hits) ? data.hits : [];
      return {
        allowed: true,
        reason_code: res.reason_code ?? "ALLOW",
        hits: items,
        retrieved_at: typeof data.retrieved_at === "string" ? data.retrieved_at : new Date().toISOString(),
        cached: Boolean(data.cached),
      };
    },

    async fetchPublicSource(url: string) {
      const res = await client.evaluateAndExecuteRead("SUPPLIER_SEARCH", "sourcex/fetch", {
        procurement_id: procurementId,
        url,
      });
      if (res.decision !== "ALLOW" || !res.executed || !res.data || typeof res.data !== "object") {
        return {
          allowed: false,
          reason_code: res.reason_code ?? "DENIED",
        };
      }
      const envelope = res.data as Record<string, unknown>;
      const data = (
        envelope.kind === "connector_data" && envelope.content && typeof envelope.content === "object"
          ? envelope.content
          : envelope
      ) as {
        original_url?: string;
        final_url?: string;
        mime_type?: string;
        retrieved_at?: string;
        text?: string;
        binary_base64?: string;
      };
      return {
        allowed: true,
        reason_code: res.reason_code ?? "ALLOW",
        source: {
          original_url: data.original_url ?? url,
          final_url: data.final_url ?? url,
          mime_type: data.mime_type ?? "text/html",
          retrieved_at: data.retrieved_at ?? new Date().toISOString(),
          text: data.text,
          binary_base64: data.binary_base64,
        },
      };
    },
  };
}
