-- Phase 3 & Phase 5 Strengthening — Additive Migration 0008
-- 1. Enforces append-only immutability on supplier_verification_documents (PR #203 audit hardening)
-- 2. Adds policy-governed multi-party Escrow Lifecycle state machine & immutable event trail:
--    CREATED -> FUNDED -> SUPPLIER_ACKNOWLEDGED -> DELIVERY_PENDING -> DELIVERY_CONFIRMED
--    -> RELEASE_PENDING -> RELEASED (plus DISPUTED, REFUND_PENDING, REFUNDED, EXPIRED, CANCELLED)

CREATE OR REPLACE FUNCTION supplier_verification_docs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'supplier_verification_documents rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS supplier_verification_docs_append_only_trg ON supplier_verification_documents;
CREATE TRIGGER supplier_verification_docs_append_only_trg
  BEFORE UPDATE OR DELETE ON supplier_verification_documents
  FOR EACH ROW EXECUTE FUNCTION supplier_verification_docs_append_only();

CREATE TABLE IF NOT EXISTS escrow_lifecycle_records (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id         uuid NOT NULL REFERENCES procurements (id),
  owner_id               uuid NOT NULL REFERENCES users (id),
  supplier_id            uuid NOT NULL REFERENCES suppliers (id),
  action_id              uuid REFERENCES actions (id),
  network                text NOT NULL DEFAULT 'preprod' CHECK (network IN ('preprod', 'preview')),
  status                 text NOT NULL CHECK (status IN (
                           'CREATED',
                           'FUNDED',
                           'SUPPLIER_ACKNOWLEDGED',
                           'DELIVERY_PENDING',
                           'DELIVERY_CONFIRMED',
                           'RELEASE_PENDING',
                           'RELEASED',
                           'DISPUTED',
                           'REFUND_PENDING',
                           'REFUNDED',
                           'EXPIRED',
                           'CANCELLED'
                         )),
  amount_tada            text NOT NULL,
  script_address         text NOT NULL,
  lock_tx_hash           text,
  settlement_tx_hash     text,
  refund_deadline        timestamptz NOT NULL,
  supplier_acked_at      timestamptz,
  delivery_confirmed_at  timestamptz,
  dispute_reason         text,
  dispute_resolution     text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (procurement_id)
);
CREATE INDEX IF NOT EXISTS escrow_lifecycle_owner_idx ON escrow_lifecycle_records (owner_id, status);

CREATE TABLE IF NOT EXISTS escrow_lifecycle_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  escrow_id      uuid NOT NULL REFERENCES escrow_lifecycle_records (id),
  owner_id       uuid NOT NULL REFERENCES users (id),
  from_status    text,
  to_status      text NOT NULL,
  actor_role     text NOT NULL CHECK (actor_role IN ('owner', 'supplier', 'arbiter', 'system')),
  actor_id       text NOT NULL,
  tx_hash        text,
  reason         text NOT NULL,
  idempotency_key text UNIQUE,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS escrow_lifecycle_events_idx ON escrow_lifecycle_events (escrow_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION escrow_lifecycle_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'escrow_lifecycle_events rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS escrow_lifecycle_events_append_only_trg ON escrow_lifecycle_events;
CREATE TRIGGER escrow_lifecycle_events_append_only_trg
  BEFORE UPDATE OR DELETE ON escrow_lifecycle_events
  FOR EACH ROW EXECUTE FUNCTION escrow_lifecycle_events_append_only();
