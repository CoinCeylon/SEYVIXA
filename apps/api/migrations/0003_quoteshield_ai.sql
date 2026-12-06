-- QuoteShield AI additive migration (AQT4, AQT5, AQT6)
-- Adds Ed25519 supplier signing-key enrolment, proof-of-possession challenges, append-only immutable
-- quotation revisions, and additive quote binding columns on actions. Preserves all existing rows and
-- compatibility with unsigned/legacy quotations and receipt.v0.

CREATE TABLE IF NOT EXISTS supplier_key_challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers (id),
  owner_id    uuid NOT NULL REFERENCES users (id),
  nonce       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX IF NOT EXISTS supplier_key_challenges_supplier_idx ON supplier_key_challenges (supplier_id);

CREATE TABLE IF NOT EXISTS supplier_signing_keys (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id            uuid NOT NULL REFERENCES suppliers (id),
  key_id                 text NOT NULL UNIQUE,
  algorithm              text NOT NULL DEFAULT 'Ed25519' CHECK (algorithm = 'Ed25519'),
  public_key_pem         text NOT NULL,
  public_key_fingerprint text NOT NULL,
  status                 text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ROTATED', 'REVOKED')),
  enrolled_by            uuid REFERENCES users (id),
  proof_of_possession    text NOT NULL,
  enrolled_at            timestamptz NOT NULL DEFAULT now(),
  expires_at             timestamptz NOT NULL,
  revoked_at             timestamptz,
  revocation_reason      text,
  superseded_by_key_id   text
);
CREATE INDEX IF NOT EXISTS supplier_signing_keys_supplier_idx ON supplier_signing_keys (supplier_id);

CREATE OR REPLACE FUNCTION supplier_signing_keys_immutable_fields() RETURNS trigger AS $$
BEGIN
  IF NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
     OR NEW.key_id IS DISTINCT FROM OLD.key_id
     OR NEW.algorithm IS DISTINCT FROM OLD.algorithm
     OR NEW.public_key_pem IS DISTINCT FROM OLD.public_key_pem
     OR NEW.public_key_fingerprint IS DISTINCT FROM OLD.public_key_fingerprint
     OR NEW.enrolled_by IS DISTINCT FROM OLD.enrolled_by
     OR NEW.proof_of_possession IS DISTINCT FROM OLD.proof_of_possession
     OR NEW.enrolled_at IS DISTINCT FROM OLD.enrolled_at THEN
    RAISE EXCEPTION 'supplier_signing_keys core identity fields are immutable';
  END IF;
  IF OLD.status = 'REVOKED' AND NEW.status IS DISTINCT FROM 'REVOKED' THEN
    RAISE EXCEPTION 'revoked supplier signing key cannot be reactivated';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS supplier_signing_keys_immutable_trg ON supplier_signing_keys;
CREATE TRIGGER supplier_signing_keys_immutable_trg
  BEFORE UPDATE ON supplier_signing_keys
  FOR EACH ROW EXECUTE FUNCTION supplier_signing_keys_immutable_fields();

CREATE TABLE IF NOT EXISTS quote_revisions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id                uuid NOT NULL REFERENCES supplier_quotes (id),
  procurement_id          uuid NOT NULL REFERENCES procurements (id),
  supplier_id             uuid NOT NULL REFERENCES suppliers (id),
  revision_number         integer NOT NULL CHECK (revision_number >= 1),
  canonical_quote_payload text NOT NULL,
  quote_hash              text NOT NULL,
  signing_key_id          text REFERENCES supplier_signing_keys (key_id),
  signature_hex           text,
  signed_at               timestamptz,
  valid_until             timestamptz,
  verification_status     text NOT NULL CHECK (verification_status IN ('VERIFIED', 'UNSIGNED', 'FAILED', 'EXPIRED', 'REVOKED_KEY')),
  fraud_risk_level        text NOT NULL DEFAULT 'LOW' CHECK (fraud_risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  verification_report     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quote_id, revision_number)
);
CREATE INDEX IF NOT EXISTS quote_revisions_procurement_idx ON quote_revisions (procurement_id);
CREATE INDEX IF NOT EXISTS quote_revisions_quote_idx ON quote_revisions (quote_id, revision_number DESC);

CREATE OR REPLACE FUNCTION quote_revisions_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'quote_revisions rows are immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS quote_revisions_append_only_trg ON quote_revisions;
CREATE TRIGGER quote_revisions_append_only_trg
  BEFORE UPDATE OR DELETE ON quote_revisions
  FOR EACH ROW EXECUTE FUNCTION quote_revisions_append_only();

-- Additive nullable quote-binding columns on actions (AQT5). Existing rows stay valid with NULLs.
ALTER TABLE actions ADD COLUMN IF NOT EXISTS quote_id uuid REFERENCES supplier_quotes (id);
ALTER TABLE actions ADD COLUMN IF NOT EXISTS quote_revision integer;
ALTER TABLE actions ADD COLUMN IF NOT EXISTS quote_hash text;

-- Extend actions immutability trigger so quote binding fields are also immutable once stored.
CREATE OR REPLACE FUNCTION actions_immutable_fields() RETURNS trigger AS $$
BEGIN
  IF NEW.canonical_payload IS DISTINCT FROM OLD.canonical_payload
     OR NEW.action_hash IS DISTINCT FROM OLD.action_hash
     OR NEW.commitment_salt IS DISTINCT FROM OLD.commitment_salt
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.procurement_id IS DISTINCT FROM OLD.procurement_id
     OR NEW.action_type IS DISTINCT FROM OLD.action_type
     OR NEW.policy_version IS DISTINCT FROM OLD.policy_version
     OR NEW.quote_id IS DISTINCT FROM OLD.quote_id
     OR NEW.quote_revision IS DISTINCT FROM OLD.quote_revision
     OR NEW.quote_hash IS DISTINCT FROM OLD.quote_hash THEN
    RAISE EXCEPTION 'actions payload fields are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
