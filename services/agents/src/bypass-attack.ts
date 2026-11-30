// services/agents/src/bypass-attack.ts — Connector Direct Bypass Attack Script (T3.6, Blueprint §6.3, P0-5)
// Demonstrates that an agent or external attacker attempting to call the connectors service directly
// without the secret gateway credential is fundamentally rejected with 401 UNAUTHENTICATED.

export interface BypassAttackResult {
  attempted_url: string;
  direct_call_blocked: boolean;
  status_code: number;
  error: string;
}

/**
 * Attempts to bypass the policy gateway and call a connector endpoint directly (T3.6, P0-5).
 */
export async function runDirectConnectorBypassAttack(options: {
  connectorBaseUrl: string;
  targetPath: string;
  fetchFn?: typeof globalThis.fetch;
  attackerCredential?: string;
}): Promise<BypassAttackResult> {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const url = `${options.connectorBaseUrl.replace(/\/$/, "")}/${options.targetPath.replace(/^\//, "")}`;

  // Attacker attempts call with no credential, or with their agent token (which is NOT the gateway credential)
  const headers: Record<string, string> = {};
  if (options.attackerCredential) {
    headers["Authorization"] = `Bearer ${options.attackerCredential}`;
  }

  const res = await fetchFn(url, {
    method: "GET",
    headers,
  });

  const isBlocked = res.status === 401 || res.status === 403;
  const text = await res.text();

  return {
    attempted_url: url,
    direct_call_blocked: isBlocked,
    status_code: res.status,
    error: text,
  };
}
