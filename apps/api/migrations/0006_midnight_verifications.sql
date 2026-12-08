-- Migration 0006: Midnight Supplier Eligibility Verification Evidence (Additive, Append-Only)
-- Persists cryptographic Midnight Preview (Level 1) and Simulated Fallback (Level 2)
-- verification results bound to (procurement_id, owner_id, supplier_id, challenge_nonce).

CREATE TABLE IF NOT EXISTS midnight_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id uuid NOT NULL REFERENCES procurements(id),
  owner_id uuid NOT NULL REFERENCES users(id),
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  credential_issuer text NOT NULL,
  credential_expiry timestamptz,
  verification_level integer NOT NULL CHECK (verification_level IN (1, 2)),
  verification_mode text NOT NULL CHECK (verification_mode IN ('midnight_preview_zk', 'simulated_fallback')),
  preview_tx_hash text,
  contract_address text,
  challenge_nonce text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  valid boolean NOT NULL,
  failure_reason text,
  verification_reference text NOT NULL
);

CREATE INDEX IF NOT EXISTS midnight_verifications_proc_owner_idx
  ON midnight_verifications (procurement_id, owner_id, verified_at DESC);

CREATE OR REPLACE FUNCTION midnight_verifications_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'midnight_verifications is append-only (UPDATE and DELETE are forbidden)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS midnight_verifications_append_only_trg ON midnight_verifications;
CREATE TRIGGER midnight_verifications_append_only_trg
  BEFORE UPDATE OR DELETE ON midnight_verifications
  FOR EACH ROW EXECUTE FUNCTION midnight_verifications_append_only();
