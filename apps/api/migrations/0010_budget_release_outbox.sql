-- PR #209 — Durable Workflow Budget Reservation Recovery Outbox & Audit Trail (Additive Migration 0010)
-- Guarantees that workflow cancellation, rejection, failure compensation, and approval-blocked
-- reservation releases commit atomically with workflow state changes and recover across crashes,
-- external BudgetGuard failures, timeouts, and concurrent workers.

CREATE TABLE IF NOT EXISTS budget_release_outbox (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type        text NOT NULL CHECK (event_type IN (
                      'WORKFLOW_CANCELLED',
                      'WORKFLOW_REJECTED',
                      'WORKFLOW_FAILED_COMPENSATION',
                      'APPROVAL_BLOCKED_COMPENSATION',
                      'RECONCILIATION_RELEASE'
                    )),
  workflow_id       uuid REFERENCES procurement_workflows (id),
  procurement_id    uuid NOT NULL REFERENCES procurements (id),
  owner_id          uuid NOT NULL REFERENCES users (id),
  reservation_id    uuid NOT NULL REFERENCES budget_reservations (id),
  idempotency_key   text NOT NULL UNIQUE,
  status            text NOT NULL DEFAULT 'PENDING' CHECK (status IN (
                      'PENDING',
                      'PROCESSING',
                      'COMPLETED',
                      'DEAD_LETTER'
                    )),
  attempts          integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts      integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  next_attempt_at   timestamptz NOT NULL DEFAULT now(),
  lease_expires_at  timestamptz,
  last_error        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  processed_at      timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS budget_release_outbox_active_res_idx
  ON budget_release_outbox (reservation_id)
  WHERE status IN ('PENDING', 'PROCESSING');

CREATE INDEX IF NOT EXISTS budget_release_outbox_due_idx
  ON budget_release_outbox (status, next_attempt_at, lease_expires_at);

CREATE INDEX IF NOT EXISTS budget_release_outbox_owner_idx
  ON budget_release_outbox (owner_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS budget_release_outbox_audit (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outbox_id       uuid NOT NULL REFERENCES budget_release_outbox (id),
  owner_id        uuid NOT NULL REFERENCES users (id),
  procurement_id  uuid NOT NULL REFERENCES procurements (id),
  reservation_id  uuid NOT NULL REFERENCES budget_reservations (id),
  action          text NOT NULL CHECK (action IN (
                    'ENQUEUED',
                    'CLAIMED',
                    'COMPLETED',
                    'RETRY_SCHEDULED',
                    'DEAD_LETTERED',
                    'RECONCILED'
                  )),
  attempt         integer NOT NULL DEFAULT 0,
  detail          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS budget_release_outbox_audit_outbox_idx
  ON budget_release_outbox_audit (outbox_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION budget_release_outbox_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'budget_release_outbox_audit rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS budget_release_outbox_audit_append_only_trg ON budget_release_outbox_audit;
CREATE TRIGGER budget_release_outbox_audit_append_only_trg
  BEFORE UPDATE OR DELETE ON budget_release_outbox_audit
  FOR EACH ROW EXECUTE FUNCTION budget_release_outbox_audit_append_only();
