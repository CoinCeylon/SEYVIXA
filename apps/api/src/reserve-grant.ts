// D81, Blueprint 6.3/6.4: which active grant a workflow budget reservation runs under.
// Only an active grant that carries budget:reserve may reserve. The Finance Agent's own grant is preferred.
import type { Permission } from "@seyvixa/shared";
import { FINANCE_AGENT_ID } from "@seyvixa/agents/types";

export type ReserveIdentity = "finance_agent" | "other_grant_holder" | "none";

export function selectReserveGrant(permissions: readonly Permission[]): {
  grant: Permission | null;
  identity: ReserveIdentity;
} {
  const eligible = permissions.filter((p) => p.revoked_at === null && p.scopes.includes("budget:reserve"));
  const finance = eligible.find((p) => p.agent_id === FINANCE_AGENT_ID);
  const grant = finance ?? eligible[0] ?? null;
  return { grant, identity: grant === null ? "none" : finance ? "finance_agent" : "other_grant_holder" };
}
