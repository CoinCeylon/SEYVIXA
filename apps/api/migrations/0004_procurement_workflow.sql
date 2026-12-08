-- Connected Owner-Controlled AI Procurement Workflow persistence (additive migration 0004)
-- Persists workflow orchestration state, exact quote/amount/recipient binding, idempotency keys,
-- and an immutable append-only workflow step audit trail. Preserves all existing tables and triggers.

CREATE TABLE IF NOT EXISTS procurement_workflows (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id          uuid NOT NULL UNIQUE REFERENCES procurements (id),
  owner_id                uuid NOT NULL REFERENCES users (id),
  idempotency_key         text UNIQUE,
  status                  text NOT NULL CHECK (status IN (
                            'PENDING',
                            'RUNNING',
                            'AWAITING_OWNER_APPROVAL',
                            'APPROVED',
                            'REJECTED',
                            'EXECUTING',
                            'SETTLEMENT_PREPARED',
                            'COMPLETED',
                            'FAILED',
                            'CANCELLED'
                          )),
  current_step            text NOT NULL,
  selected_quote_id       uuid REFERENCES supplier_quotes (id),
  selected_quote_revision integer,
  selected_quote_hash     text,
  selected_amount_lkr     numeric(14, 2),
  selected_recipient      text,
  reservation_id          uuid REFERENCES budget_reservations (id),
  proposal_action_id      uuid REFERENCES actions (id),
  escrow_action_id        uuid REFERENCES actions (id),
  receipt_id              uuid REFERENCES receipts (id),
  state_snapshot          jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_error              text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS procurement_workflows_owner_idx ON procurement_workflows (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS procurement_workflow_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id    uuid NOT NULL REFERENCES procurement_workflows (id),
  procurement_id uuid NOT NULL REFERENCES procurements (id),
  owner_id       uuid NOT NULL REFERENCES users (id),
  step_name      text NOT NULL,
  agent_name     text NOT NULL,
  status         text NOT NULL CHECK (status IN (
                   'STARTED',
                   'SUCCEEDED',
                   'FAILED',
                   'SKIPPED',
                   'FALLBACK',
                   'AWAITING_APPROVAL',
                   'APPROVED',
                   'REJECTED',
                   'CANCELLED',
                   'RETRIED'
                 )),
  attempt        integer NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  detail         jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message  text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS procurement_workflow_events_wf_idx ON procurement_workflow_events (workflow_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION procurement_workflow_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'procurement_workflow_events rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS procurement_workflow_events_append_only_trg ON procurement_workflow_events;
CREATE TRIGGER procurement_workflow_events_append_only_trg
  BEFORE UPDATE OR DELETE ON procurement_workflow_events
  FOR EACH ROW EXECUTE FUNCTION procurement_workflow_events_append_only();
