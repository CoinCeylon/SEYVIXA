// apps/web/lib/agent-registry-client.ts
// Typed browser client for SEYVIXA's AI Agent Registry & Centralized Permission Management API (PR #216).
// Security invariants:
//   - Authenticates strictly via HttpOnly `sva_session` cookie (`credentials: "include"`).
//   - Never stores, caches, or logs `sva_*` agent credentials in localStorage/sessionStorage.
//   - Never trusts client-side state over backend Policy Gateway enforcement.

export const AGENT_PROVIDERS = ["openai", "anthropic", "google", "mcp", "custom"] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];

export const AGENT_TYPES = ["assistant", "autonomous", "tool_runner", "commerce", "custom"] as const;
export type AgentType = (typeof AGENT_TYPES)[number];

export type AgentLifecycleStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export const ALL_TOOL_SCOPES = [
  "supplier:search",
  "quote:read",
  "file:read",
  "file:write",
  "proposal:prepare",
  "budget:read",
  "budget:check",
  "budget:reserve",
  "tool:execute",
  "document:share",
  "api:call",
  "finance:spend",
] as const;

export interface RegisteredAgent {
  readonly id: string;
  readonly owner_id: string;
  readonly name: string;
  readonly provider: AgentProvider;
  readonly provider_verified: boolean;
  readonly agent_type: AgentType;
  readonly description: string | null;
  readonly status: AgentLifecycleStatus;
  readonly credential_ref: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_activity_at: string | null;
  readonly revoked_at: string | null;
}

export interface AgentPermissionGrant {
  readonly id: string;
  readonly agent_id: string;
  readonly owner_id: string;
  readonly scopes: readonly string[];
  readonly spend_limit: string;
  readonly expires_at: string;
  readonly revoked_at: string | null;
  readonly issuer: string;
  readonly active: boolean;
}

export interface AgentPermissionsResponse {
  readonly agent_id: string;
  readonly active_grant: AgentPermissionGrant | null;
  readonly history: readonly AgentPermissionGrant[];
}

export interface RegisterAgentInput {
  readonly name: string;
  readonly provider?: AgentProvider;
  readonly agent_type?: AgentType;
  readonly description?: string | null;
}

export interface RegisterAgentResponse {
  readonly agent: RegisteredAgent;
  /** Returned ONCE at registration. Must never be persisted to browser storage. */
  readonly credential_token: string;
  readonly trace_id: string;
}

export interface SetPermissionsInput {
  readonly scopes?: readonly string[];
  readonly spend_limit?: string;
  readonly expires_at?: string;
  readonly revoke_all?: boolean;
}

export interface SetPermissionsResponse {
  readonly grant: AgentPermissionGrant | null;
  readonly revoked_previous: number;
  readonly trace_id: string;
}

export interface TransitionAgentResponse {
  readonly agent: RegisteredAgent;
  readonly revoked_grants: number;
  readonly trace_id: string;
}

export class AgentRegistryApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly problems?: readonly string[];

  constructor(status: number, code: string, message: string, problems?: readonly string[]) {
    super(message);
    this.name = "AgentRegistryApiError";
    this.status = status;
    this.code = code;
    this.problems = problems;
  }
}

export interface AgentRegistryClientOptions {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

function defaultBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || "";
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  options?: AgentRegistryClientOptions,
): Promise<T> {
  const baseUrl = (options?.baseUrl ?? defaultBaseUrl()).replace(/\/+$/, "");
  const fetchFn = options?.fetchImpl ?? fetch;
  const res = await fetchFn(`${baseUrl}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = (await res.json()) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const code = typeof parsed?.error === "string" ? parsed.error : `HTTP_${res.status}`;
    const message =
      typeof parsed?.message === "string"
        ? parsed.message
        : `Request failed with HTTP ${res.status} (${code})`;
    const problems = Array.isArray(parsed?.problems)
      ? parsed.problems.map((p) => String(p))
      : undefined;
    throw new AgentRegistryApiError(res.status, code, message, problems);
  }
  return parsed as T;
}

export async function listRegisteredAgents(
  options?: AgentRegistryClientOptions,
): Promise<RegisteredAgent[]> {
  const data = await requestJson<{ agents: RegisteredAgent[] }>("/api/agents", { method: "GET" }, options);
  return data.agents ?? [];
}

export async function registerAgent(
  input: RegisterAgentInput,
  options?: AgentRegistryClientOptions,
): Promise<RegisterAgentResponse> {
  return requestJson<RegisterAgentResponse>(
    "/api/agents",
    { method: "POST", body: JSON.stringify(input) },
    options,
  );
}

export async function updateRegisteredAgent(
  agentId: string,
  patch: Partial<RegisterAgentInput>,
  options?: AgentRegistryClientOptions,
): Promise<{ agent: RegisteredAgent; trace_id: string }> {
  return requestJson<{ agent: RegisteredAgent; trace_id: string }>(
    `/api/agents/${encodeURIComponent(agentId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    options,
  );
}

export async function suspendRegisteredAgent(
  agentId: string,
  reason?: string,
  options?: AgentRegistryClientOptions,
): Promise<TransitionAgentResponse> {
  return requestJson<TransitionAgentResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/suspend`,
    { method: "POST", body: JSON.stringify(reason ? { reason } : {}) },
    options,
  );
}

export async function reactivateRegisteredAgent(
  agentId: string,
  reason?: string,
  options?: AgentRegistryClientOptions,
): Promise<TransitionAgentResponse> {
  return requestJson<TransitionAgentResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/reactivate`,
    { method: "POST", body: JSON.stringify(reason ? { reason } : {}) },
    options,
  );
}

export async function revokeRegisteredAgent(
  agentId: string,
  reason?: string,
  options?: AgentRegistryClientOptions,
): Promise<TransitionAgentResponse> {
  return requestJson<TransitionAgentResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/revoke`,
    { method: "POST", body: JSON.stringify(reason ? { reason } : {}) },
    options,
  );
}

export async function getAgentPermissions(
  agentId: string,
  options?: AgentRegistryClientOptions,
): Promise<AgentPermissionsResponse> {
  return requestJson<AgentPermissionsResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/permissions`,
    { method: "GET" },
    options,
  );
}

export async function setAgentPermissions(
  agentId: string,
  input: SetPermissionsInput,
  options?: AgentRegistryClientOptions,
): Promise<SetPermissionsResponse> {
  return requestJson<SetPermissionsResponse>(
    `/api/agents/${encodeURIComponent(agentId)}/permissions`,
    { method: "PUT", body: JSON.stringify(input) },
    options,
  );
}
