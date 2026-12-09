-- PR #214 — AI Agent Registry & Centralized Permission Management (Additive Migration 0011)
-- Extends existing `agents` table with owner isolation, provider metadata, lifecycle timestamps,
-- and non-secret credential references while preserving 100% backward compatibility with existing
-- seeded/test agents (owner_id nullable for legacy fixtures).
-- Adds immutable append-only `agent_registry_audit` table.

ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS owner_id          uuid REFERENCES users (id),
  ADD COLUMN IF NOT EXISTS provider          text NOT NULL DEFAULT 'custom',
  ADD COLUMN IF NOT EXISTS provider_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS agent_type        text NOT NULL DEFAULT 'assistant',
  ADD COLUMN IF NOT EXISTS description       text,
  ADD COLUMN IF NOT EXISTS credential_ref    text,
  ADD COLUMN IF NOT EXISTS created_at        timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at        timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_activity_at  timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_at        timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS agents_owner_name_active_idx
  ON agents (owner_id, lower(name))
  WHERE owner_id IS NOT NULL AND status <> 'REVOKED';

CREATE INDEX IF NOT EXISTS agents_owner_status_idx
  ON agents (owner_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_registry_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id),
  agent_id   uuid,
  action     text NOT NULL CHECK (action IN (
               'AGENT_REGISTERED',
               'AGENT_UPDATED',
               'AGENT_SUSPENDED',
               'AGENT_REACTIVATED',
               'AGENT_REVOKED',
               'PERMISSIONS_GRANTED',
               'PERMISSIONS_UPDATED',
               'PERMISSIONS_REVOKED',
               'UNAUTHORIZED_ATTEMPT'
             )),
  decision   text NOT NULL CHECK (decision IN ('ALLOW', 'DENY')),
  trace_id   text NOT NULL,
  detail     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_registry_audit_owner_idx
  ON agent_registry_audit (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_registry_audit_agent_idx
  ON agent_registry_audit (agent_id, created_at DESC);

CREATE OR REPLACE FUNCTION agent_registry_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'agent_registry_audit rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS agent_registry_audit_append_only_trg ON agent_registry_audit;
CREATE TRIGGER agent_registry_audit_append_only_trg
  BEFORE UPDATE OR DELETE ON agent_registry_audit
  FOR EACH ROW EXECUTE FUNCTION agent_registry_audit_append_only();
