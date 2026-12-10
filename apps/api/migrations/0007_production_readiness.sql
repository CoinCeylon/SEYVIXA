-- Phase 2-4 Production Readiness Persistence (Additive Migration 0007)
-- Adds:
--   1. Persistent Live Agent Runner sessions & append-only execution trace logs
--   2. Extensible Supplier Eligibility Verification profiles & document evidence
--   3. Department/Project Internal Budget Ledgers & immutable append-only ledger entries
-- Preserves all existing tables, triggers, and backward compatibility.

-- ============================================================================
-- 1. LIVE AGENT RUNNER SESSIONS & APPEND-ONLY EXECUTION LOGS (Phase 2)
-- ============================================================================

CREATE TABLE IF NOT EXISTS agent_execution_sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id       uuid NOT NULL REFERENCES procurements (id),
  owner_id             uuid NOT NULL REFERENCES users (id),
  agent_id             uuid REFERENCES agents (id),
  trace_id             text NOT NULL,
  idempotency_key      text UNIQUE,
  status               text NOT NULL CHECK (status IN (
                         'PENDING',
                         'RUNNING',
                         'WAITING_FOR_APPROVAL',
                         'APPROVED',
                         'EXECUTING',
                         'COMPLETED',
                         'FAILED',
                         'CANCELLED'
                       )),
  current_step         text NOT NULL DEFAULT 'RECEIVED',
  attempt_count        integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts         integer NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_retry_at        timestamptz,
  timeout_ms           integer NOT NULL DEFAULT 30000 CHECK (timeout_ms >= 500),
  selected_supplier_id uuid REFERENCES suppliers (id),
  selected_quote_id    uuid REFERENCES supplier_quotes (id),
  reservation_id       uuid REFERENCES budget_reservations (id),
  action_id            uuid REFERENCES actions (id),
  recommendation       jsonb,
  execution_report     jsonb,
  last_error           text,
  started_at           timestamptz,
  completed_at         timestamptz,
  cancelled_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_exec_sessions_owner_idx ON agent_execution_sessions (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS agent_exec_sessions_status_idx ON agent_execution_sessions (status, next_retry_at);

CREATE TABLE IF NOT EXISTS agent_execution_logs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid NOT NULL REFERENCES agent_execution_sessions (id),
  trace_id       text NOT NULL,
  owner_id       uuid NOT NULL REFERENCES users (id),
  step_name      text NOT NULL,
  level          text NOT NULL CHECK (level IN ('INFO', 'WARN', 'ERROR', 'AUDIT')),
  message        text NOT NULL,
  detail         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_exec_logs_session_idx ON agent_execution_logs (session_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION agent_execution_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'agent_execution_logs rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS agent_execution_logs_append_only_trg ON agent_execution_logs;
CREATE TRIGGER agent_execution_logs_append_only_trg
  BEFORE UPDATE OR DELETE ON agent_execution_logs
  FOR EACH ROW EXECUTE FUNCTION agent_execution_logs_append_only();

-- ============================================================================
-- 2. EXTENSIBLE SUPPLIER ELIGIBILITY VERIFICATION (Phase 3)
-- ============================================================================

CREATE TABLE IF NOT EXISTS supplier_verifications (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id              uuid NOT NULL REFERENCES suppliers (id),
  owner_id                 uuid NOT NULL REFERENCES users (id),
  provider_name            text NOT NULL,
  status                   text NOT NULL CHECK (status IN (
                             'UNVERIFIED',
                             'PENDING',
                             'VERIFIED',
                             'REJECTED',
                             'EXPIRED',
                             'MANUAL_REVIEW'
                           )),
  business_reg_number      text,
  tax_id                   text,
  country_code             text NOT NULL DEFAULT 'LK',
  risk_score               integer CHECK (risk_score >= 0 AND risk_score <= 100),
  risk_level               text NOT NULL DEFAULT 'MEDIUM' CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  risk_factors             jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence_refs            jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewer_notes           text,
  verified_by              text,
  verified_at              timestamptz,
  expires_at               timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, owner_id)
);
CREATE INDEX IF NOT EXISTS supplier_verifications_owner_idx ON supplier_verifications (owner_id, status);

CREATE TABLE IF NOT EXISTS supplier_verification_documents (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_id   uuid NOT NULL REFERENCES supplier_verifications (id),
  supplier_id       uuid NOT NULL REFERENCES suppliers (id),
  owner_id          uuid NOT NULL REFERENCES users (id),
  document_type     text NOT NULL CHECK (document_type IN (
                      'BUSINESS_REGISTRATION',
                      'TAX_CERTIFICATE',
                      'BANK_CONFIRMATION',
                      'QUALITY_CERTIFICATION',
                      'IDENTITY_PROOF'
                    )),
  document_ref      text NOT NULL,
  sha256_hash       text NOT NULL CHECK (sha256_hash ~ '^[0-9a-f]{64}$'),
  review_status     text NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'ACCEPTED', 'REJECTED')),
  uploaded_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_verif_docs_verif_idx ON supplier_verification_documents (verification_id);

-- ============================================================================
-- 3. INTERNAL DEPARTMENT / PROJECT BUDGET LEDGERS (Phase 4)
-- ============================================================================

CREATE TABLE IF NOT EXISTS internal_budget_ledgers (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id                 uuid NOT NULL REFERENCES users (id),
  department               text NOT NULL,
  project_code             text NOT NULL,
  currency                 text NOT NULL DEFAULT 'LKR',
  total_budget_lkr         numeric(14, 2) NOT NULL CHECK (total_budget_lkr > 0),
  approval_threshold_lkr   numeric(14, 2) NOT NULL CHECK (approval_threshold_lkr >= 0),
  ledger_kind              text NOT NULL DEFAULT 'INTERNAL_LEDGER' CHECK (ledger_kind = 'INTERNAL_LEDGER'),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, department, project_code)
);

CREATE TABLE IF NOT EXISTS budget_ledger_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_id         uuid NOT NULL REFERENCES internal_budget_ledgers (id),
  procurement_id    uuid REFERENCES procurements (id),
  owner_id          uuid NOT NULL REFERENCES users (id),
  lifecycle_stage   text NOT NULL CHECK (lifecycle_stage IN (
                      'AVAILABLE',
                      'RESERVED',
                      'APPROVED',
                      'COMMITTED',
                      'SETTLED',
                      'RELEASED'
                    )),
  amount_lkr        numeric(14, 2) NOT NULL CHECK (amount_lkr > 0),
  idempotency_key   text NOT NULL UNIQUE,
  actor             text NOT NULL,
  reason            text NOT NULL,
  external_ref      text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS budget_ledger_entries_ledger_idx ON budget_ledger_entries (ledger_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION budget_ledger_entries_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'budget_ledger_entries rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS budget_ledger_entries_append_only_trg ON budget_ledger_entries;
CREATE TRIGGER budget_ledger_entries_append_only_trg
  BEFORE UPDATE OR DELETE ON budget_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION budget_ledger_entries_append_only();
