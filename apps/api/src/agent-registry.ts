// PR #214 — AI Agent Registry & Centralized Permission Management Service
// Reuses SEYVIXA's existing `agents` SHA-256 `sva_*` credential model (`agent-auth.ts`) and
// HMAC-SHA256 signed `agent_grants` (`grants.ts`) without creating duplicate auth systems.
// Security invariants:
//   - Strict owner isolation on every read/write operation (cross-owner returns 404).
//   - Credentials are returned ONCE at registration; `credential_hash` is NEVER returned or logged.
//   - `provider_verified` is always `false` on registration (user declaration != verified provider).
//   - Suspension & revocation take effect immediately on the trusted Policy Gateway path.
//   - Revocation is irreversible and immediately revokes all active signed grants.
//   - Every lifecycle and permission change writes an immutable row to `agent_registry_audit`.

import { randomBytes } from "node:crypto";
import { computeGrantIntegrityTag, idSchema, positiveLkrAmountSchema } from "@seyvixa/shared";
import { generateAgentToken, hashAgentToken, type Queryable } from "./agent-auth.ts";
import type { ExecuteTransaction } from "./execute.ts";
import { API_GRANT_ISSUER, checkScopesForNewGrant, createGrant, loadValidGrant } from "./grants.ts";

export const AGENT_PROVIDERS = ["openai", "anthropic", "google", "mcp", "custom"] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];

export const AGENT_TYPES = ["assistant", "autonomous", "tool_runner", "commerce", "custom"] as const;
export type AgentType = (typeof AGENT_TYPES)[number];

export type AgentLifecycleStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export interface RegisteredAgentRecord {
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

export interface AgentPermissionView {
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

export type RegistryResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: 400 | 404 | 409; readonly error: string; readonly message: string; readonly problems?: readonly string[] };

function toIso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function toIsoOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : toIso(v);
}

function newTraceId(): string {
  return `trc_${randomBytes(12).toString("hex")}`;
}

function mapAgentRow(r: Record<string, unknown>): RegisteredAgentRecord {
  return {
    id: String(r.id),
    owner_id: String(r.owner_id),
    name: String(r.name),
    provider: String(r.provider ?? "custom") as AgentProvider,
    provider_verified: Boolean(r.provider_verified),
    agent_type: String(r.agent_type ?? "assistant") as AgentType,
    description: r.description ? String(r.description) : null,
    status: String(r.status) as AgentLifecycleStatus,
    credential_ref: r.credential_ref ? String(r.credential_ref) : null,
    created_at: toIso(r.created_at),
    updated_at: toIso(r.updated_at),
    last_activity_at: toIsoOrNull(r.last_activity_at),
    revoked_at: toIsoOrNull(r.revoked_at),
  };
}

export async function recordAgentRegistryAudit(
  db: Queryable,
  input: {
    readonly ownerId: string;
    readonly agentId: string | null;
    readonly action:
      | "AGENT_REGISTERED"
      | "AGENT_UPDATED"
      | "AGENT_SUSPENDED"
      | "AGENT_REACTIVATED"
      | "AGENT_REVOKED"
      | "PERMISSIONS_GRANTED"
      | "PERMISSIONS_UPDATED"
      | "PERMISSIONS_REVOKED"
      | "UNAUTHORIZED_ATTEMPT";
    readonly decision: "ALLOW" | "DENY";
    readonly detail?: Record<string, unknown>;
    readonly now: Date;
  },
): Promise<string> {
  const traceId = newTraceId();
  await db.query(
    `INSERT INTO agent_registry_audit (owner_id, agent_id, action, decision, trace_id, detail, created_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [input.ownerId, input.agentId, input.action, input.decision, traceId, JSON.stringify(input.detail ?? {}), input.now],
  );
  return traceId;
}

async function revokeAllActiveGrantsForAgent(
  txDb: Queryable,
  ownerId: string,
  agentId: string,
  integrityKey: string,
  now: Date,
): Promise<number> {
  const active = await txDb.query(
    `SELECT id, agent_id, owner_id, scopes, spend_limit::text AS spend_limit, expires_at, issuer
       FROM agent_grants
      WHERE agent_id = $1 AND owner_id = $2 AND revoked_at IS NULL
      FOR UPDATE`,
    [agentId, ownerId],
  );
  for (const row of active.rows) {
    const newTag = computeGrantIntegrityTag(
      {
        id: String(row.id),
        agent_id: String(row.agent_id),
        owner_id: String(row.owner_id),
        scopes: row.scopes as string[],
        spend_limit: String(row.spend_limit),
        expires_at: toIso(row.expires_at),
        revoked_at: now.toISOString(),
        issuer: String(row.issuer),
      },
      integrityKey,
    );
    await txDb.query(
      `UPDATE agent_grants SET revoked_at = $2, integrity_tag = $3 WHERE id = $1`,
      [row.id, now, newTag],
    );
  }
  return active.rows.length;
}

export async function registerAgent(
  db: Queryable,
  ownerId: string,
  input: {
    readonly name: string;
    readonly provider?: AgentProvider;
    readonly agent_type?: AgentType;
    readonly description?: string | null;
  },
  deps: { readonly transaction?: ExecuteTransaction; readonly now: () => Date },
): Promise<RegistryResult<{ readonly agent: RegisteredAgentRecord; readonly credential_token: string; readonly trace_id: string }>> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 100) {
    return { ok: false, status: 400, error: "INVALID_REQUEST", message: "Agent name must be 2-100 characters" };
  }
  const provider: AgentProvider = input.provider ?? "custom";
  const agentType: AgentType = input.agent_type ?? "assistant";
  const description = input.description?.trim() || null;
  const now = deps.now();

  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  return runInTx(async (txDb) => {
    const dup = await txDb.query(
      `SELECT id FROM agents WHERE owner_id = $1 AND lower(name) = lower($2) AND status <> 'REVOKED'`,
      [cleanOwner, cleanName],
    );
    if (dup.rows.length > 0) {
      return {
        ok: false,
        status: 409,
        error: "AGENT_ALREADY_EXISTS",
        message: `An active or suspended agent named '${cleanName}' already exists for this owner`,
      };
    }

    const token = generateAgentToken();
    const credHash = hashAgentToken(token);
    const credRef = `cred_${randomBytes(6).toString("hex")}`;

    const ins = await txDb.query(
      `INSERT INTO agents
         (owner_id, name, provider, provider_verified, agent_type, description, status, credential_hash, credential_ref, created_at, updated_at)
       VALUES ($1, $2, $3, false, $4, $5, 'ACTIVE', $6, $7, $8, $8)
       RETURNING id, owner_id, name, provider, provider_verified, agent_type, description, status,
                 credential_ref, created_at, updated_at, last_activity_at, revoked_at`,
      [cleanOwner, cleanName, provider, agentType, description, credHash, credRef, now],
    );
    const agent = mapAgentRow(ins.rows[0]!);
    const traceId = await recordAgentRegistryAudit(txDb, {
      ownerId: cleanOwner,
      agentId: agent.id,
      action: "AGENT_REGISTERED",
      decision: "ALLOW",
      detail: { name: agent.name, provider: agent.provider, agent_type: agent.agent_type, credential_ref: credRef },
      now,
    });
    return { ok: true, data: { agent, credential_token: token, trace_id: traceId } };
  });
}

export async function listOwnerAgents(db: Queryable, ownerId: string): Promise<RegisteredAgentRecord[]> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const res = await db.query(
    `SELECT id, owner_id, name, provider, provider_verified, agent_type, description, status,
            credential_ref, created_at, updated_at, last_activity_at, revoked_at
       FROM agents
      WHERE owner_id = $1
      ORDER BY created_at DESC`,
    [cleanOwner],
  );
  return res.rows.map(mapAgentRow);
}

export async function getOwnerAgent(
  db: Queryable,
  ownerId: string,
  agentId: string,
): Promise<RegisteredAgentRecord | null> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanAgent = idSchema.parse(agentId).toLowerCase();
  const res = await db.query(
    `SELECT id, owner_id, name, provider, provider_verified, agent_type, description, status,
            credential_ref, created_at, updated_at, last_activity_at, revoked_at
       FROM agents
      WHERE id = $1 AND owner_id = $2`,
    [cleanAgent, cleanOwner],
  );
  return res.rows.length === 1 ? mapAgentRow(res.rows[0]!) : null;
}

export async function updateOwnerAgent(
  db: Queryable,
  ownerId: string,
  agentId: string,
  patch: {
    readonly name?: string;
    readonly provider?: AgentProvider;
    readonly agent_type?: AgentType;
    readonly description?: string | null;
  },
  deps: { readonly transaction?: ExecuteTransaction; readonly now: () => Date },
): Promise<RegistryResult<{ readonly agent: RegisteredAgentRecord; readonly trace_id: string }>> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanAgent = idSchema.parse(agentId).toLowerCase();
  const now = deps.now();
  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  return runInTx(async (txDb) => {
    const lockRes = await txDb.query(
      `SELECT id, status, name FROM agents WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [cleanAgent, cleanOwner],
    );
    if (lockRes.rows.length !== 1) {
      return { ok: false, status: 404, error: "NOT_FOUND", message: "Agent not found for owner" };
    }
    if (String(lockRes.rows[0]!.status) === "REVOKED") {
      return { ok: false, status: 409, error: "AGENT_REVOKED", message: "Cannot update a revoked agent" };
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : undefined;
    if (nextName !== undefined && (nextName.length < 2 || nextName.length > 100)) {
      return { ok: false, status: 400, error: "INVALID_REQUEST", message: "Agent name must be 2-100 characters" };
    }
    if (nextName !== undefined && nextName.toLowerCase() !== String(lockRes.rows[0]!.name).toLowerCase()) {
      const dup = await txDb.query(
        `SELECT id FROM agents WHERE owner_id = $1 AND lower(name) = lower($2) AND status <> 'REVOKED' AND id <> $3`,
        [cleanOwner, nextName, cleanAgent],
      );
      if (dup.rows.length > 0) {
        return { ok: false, status: 409, error: "AGENT_ALREADY_EXISTS", message: "Another active agent uses this name" };
      }
    }

    const upd = await txDb.query(
      `UPDATE agents
          SET name = COALESCE($3, name),
              provider = COALESCE($4, provider),
              agent_type = COALESCE($5, agent_type),
              description = CASE WHEN $6::boolean THEN $7 ELSE description END,
              updated_at = $8
        WHERE id = $1 AND owner_id = $2
        RETURNING id, owner_id, name, provider, provider_verified, agent_type, description, status,
                  credential_ref, created_at, updated_at, last_activity_at, revoked_at`,
      [
        cleanAgent,
        cleanOwner,
        nextName ?? null,
        patch.provider ?? null,
        patch.agent_type ?? null,
        patch.description !== undefined,
        patch.description?.trim() ?? null,
        now,
      ],
    );
    const agent = mapAgentRow(upd.rows[0]!);
    const traceId = await recordAgentRegistryAudit(txDb, {
      ownerId: cleanOwner,
      agentId: agent.id,
      action: "AGENT_UPDATED",
      decision: "ALLOW",
      detail: { name: agent.name, provider: agent.provider, agent_type: agent.agent_type },
      now,
    });
    return { ok: true, data: { agent, trace_id: traceId } };
  });
}

export async function transitionOwnerAgentStatus(
  db: Queryable,
  ownerId: string,
  agentId: string,
  action: "suspend" | "reactivate" | "revoke",
  deps: { readonly transaction?: ExecuteTransaction; readonly integrityKey: string; readonly now: () => Date; readonly reason?: string },
): Promise<RegistryResult<{ readonly agent: RegisteredAgentRecord; readonly revoked_grants: number; readonly trace_id: string }>> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanAgent = idSchema.parse(agentId).toLowerCase();
  const now = deps.now();
  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  return runInTx(async (txDb) => {
    const lockRes = await txDb.query(
      `SELECT id, status FROM agents WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [cleanAgent, cleanOwner],
    );
    if (lockRes.rows.length !== 1) {
      return { ok: false, status: 404, error: "NOT_FOUND", message: "Agent not found for owner" };
    }
    const currentStatus = String(lockRes.rows[0]!.status) as AgentLifecycleStatus;

    if (currentStatus === "REVOKED" && action !== "revoke") {
      return {
        ok: false,
        status: 409,
        error: "AGENT_REVOKED",
        message: "Revoked agents cannot be suspended or reactivated; revocation is irreversible",
      };
    }

    const nextStatus: AgentLifecycleStatus =
      action === "suspend" ? "SUSPENDED" : action === "reactivate" ? "ACTIVE" : "REVOKED";

    let revokedGrants = 0;
    if (action === "revoke") {
      revokedGrants = await revokeAllActiveGrantsForAgent(txDb, cleanOwner, cleanAgent, deps.integrityKey, now);
    }

    const upd = await txDb.query(
      `UPDATE agents
          SET status = $3,
              revoked_at = CASE WHEN $3 = 'REVOKED' THEN COALESCE(revoked_at, $4) ELSE revoked_at END,
              updated_at = $4
        WHERE id = $1 AND owner_id = $2
        RETURNING id, owner_id, name, provider, provider_verified, agent_type, description, status,
                  credential_ref, created_at, updated_at, last_activity_at, revoked_at`,
      [cleanAgent, cleanOwner, nextStatus, now],
    );
    const agent = mapAgentRow(upd.rows[0]!);
    const auditAction =
      action === "suspend" ? "AGENT_SUSPENDED" : action === "reactivate" ? "AGENT_REACTIVATED" : "AGENT_REVOKED";
    const traceId = await recordAgentRegistryAudit(txDb, {
      ownerId: cleanOwner,
      agentId: agent.id,
      action: auditAction,
      decision: "ALLOW",
      detail: { from_status: currentStatus, to_status: nextStatus, revoked_grants: revokedGrants, reason: deps.reason ?? null },
      now,
    });
    return { ok: true, data: { agent, revoked_grants: revokedGrants, trace_id: traceId } };
  });
}

export async function getOwnerAgentPermissions(
  db: Queryable,
  ownerId: string,
  agentId: string,
  integrityKey: string,
  now: Date,
): Promise<RegistryResult<{ readonly agent_id: string; readonly active_grant: AgentPermissionView | null; readonly history: readonly AgentPermissionView[] }>> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanAgent = idSchema.parse(agentId).toLowerCase();
  const agent = await getOwnerAgent(db, cleanOwner, cleanAgent);
  if (!agent) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Agent not found for owner" };
  }

  const valid = await loadValidGrant(db, cleanAgent, integrityKey, now);
  const activeId = valid.ok && valid.grant.owner_id === cleanOwner ? valid.grant.id : null;

  const res = await db.query(
    `SELECT id, agent_id, owner_id, scopes, spend_limit::text AS spend_limit, expires_at, revoked_at, issuer
       FROM agent_grants
      WHERE agent_id = $1 AND owner_id = $2
      ORDER BY expires_at DESC`,
    [cleanAgent, cleanOwner],
  );
  const history: AgentPermissionView[] = res.rows.map((r) => ({
    id: String(r.id),
    agent_id: String(r.agent_id),
    owner_id: String(r.owner_id),
    scopes: r.scopes as string[],
    spend_limit: String(r.spend_limit),
    expires_at: toIso(r.expires_at),
    revoked_at: toIsoOrNull(r.revoked_at),
    issuer: String(r.issuer),
    active: String(r.id) === activeId,
  }));

  return {
    ok: true,
    data: {
      agent_id: cleanAgent,
      active_grant: history.find((h) => h.active) ?? null,
      history,
    },
  };
}

export async function setOwnerAgentPermissions(
  db: Queryable,
  ownerId: string,
  agentId: string,
  input: {
    readonly scopes?: readonly string[];
    readonly spend_limit?: string;
    readonly expires_at?: string;
    readonly revoke_all?: boolean;
  },
  deps: { readonly transaction?: ExecuteTransaction; readonly integrityKey: string; readonly now: () => Date },
): Promise<RegistryResult<{ readonly grant: AgentPermissionView | null; readonly revoked_previous: number; readonly trace_id: string }>> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanAgent = idSchema.parse(agentId).toLowerCase();
  const now = deps.now();

  if (!input.revoke_all) {
    const scopes = input.scopes ?? [];
    const problems = checkScopesForNewGrant(scopes);
    if (problems.length > 0) {
      return { ok: false, status: 400, error: "INVALID_SCOPES", message: "Permission scopes failed validation", problems };
    }
    const limitParsed = positiveLkrAmountSchema.safeParse(input.spend_limit);
    const expiresAt = input.expires_at ? new Date(input.expires_at) : null;
    if (!limitParsed.success || !expiresAt || Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
      return { ok: false, status: 400, error: "INVALID_REQUEST", message: "Valid spend_limit and future expires_at are required" };
    }
  }

  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  return runInTx(async (txDb) => {
    const lockRes = await txDb.query(
      `SELECT id, status FROM agents WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [cleanAgent, cleanOwner],
    );
    if (lockRes.rows.length !== 1) {
      return { ok: false, status: 404, error: "NOT_FOUND", message: "Agent not found for owner" };
    }
    if (String(lockRes.rows[0]!.status) === "REVOKED") {
      return { ok: false, status: 409, error: "AGENT_REVOKED", message: "Cannot modify permissions on a revoked agent" };
    }

    const revokedPrevious = await revokeAllActiveGrantsForAgent(txDb, cleanOwner, cleanAgent, deps.integrityKey, now);

    if (input.revoke_all) {
      const traceId = await recordAgentRegistryAudit(txDb, {
        ownerId: cleanOwner,
        agentId: cleanAgent,
        action: "PERMISSIONS_REVOKED",
        decision: "ALLOW",
        detail: { revoked_previous: revokedPrevious },
        now,
      });
      return { ok: true, data: { grant: null, revoked_previous: revokedPrevious, trace_id: traceId } };
    }

    const created = await createGrant(
      txDb,
      {
        ownerId: cleanOwner,
        agentId: cleanAgent,
        scopes: [...input.scopes!],
        spendLimit: input.spend_limit!,
        expiresAt: new Date(input.expires_at!),
        issuer: API_GRANT_ISSUER,
      },
      deps.integrityKey,
    );

    const traceId = await recordAgentRegistryAudit(txDb, {
      ownerId: cleanOwner,
      agentId: cleanAgent,
      action: revokedPrevious > 0 ? "PERMISSIONS_UPDATED" : "PERMISSIONS_GRANTED",
      decision: "ALLOW",
      detail: { grant_id: created.id, scopes_count: created.scopes.length, spend_limit: created.spend_limit, revoked_previous: revokedPrevious },
      now,
    });

    return {
      ok: true,
      data: {
        grant: {
          id: created.id,
          agent_id: created.agent_id,
          owner_id: created.owner_id,
          scopes: created.scopes,
          spend_limit: created.spend_limit,
          expires_at: created.expires_at.toISOString(),
          revoked_at: null,
          issuer: created.issuer,
          active: true,
        },
        revoked_previous: revokedPrevious,
        trace_id: traceId,
      },
    };
  });
}
