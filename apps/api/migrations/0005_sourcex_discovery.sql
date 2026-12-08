-- Migration 0005: SourceX Live Supplier Discovery Search Runs (Additive, Append-Only History)
-- Stores owner-scoped SourceX search runs, query metadata, discovered supplier candidates,
-- denied operations, and failure explanations without modifying any existing tables.

CREATE TABLE IF NOT EXISTS sourcex_search_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id uuid NOT NULL REFERENCES procurements(id),
  owner_id uuid NOT NULL REFERENCES users(id),
  status text NOT NULL CHECK (status IN ('SUCCEEDED', 'PARTIAL', 'FAILED')),
  source_mode text NOT NULL CHECK (source_mode IN ('serper_live', 'serper_cached', 'synthetic_fixture', 'unavailable')),
  query_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  queries_executed jsonb NOT NULL DEFAULT '[]'::jsonb,
  candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
  denied_operations jsonb NOT NULL DEFAULT '[]'::jsonb,
  failure_reason text,
  failure_detail text,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sourcex_search_runs_proc_owner_idx
  ON sourcex_search_runs (procurement_id, owner_id, created_at DESC);

CREATE OR REPLACE FUNCTION sourcex_search_runs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'sourcex_search_runs is append-only (UPDATE and DELETE are forbidden)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sourcex_search_runs_append_only_trg ON sourcex_search_runs;
CREATE TRIGGER sourcex_search_runs_append_only_trg
  BEFORE UPDATE OR DELETE ON sourcex_search_runs
  FOR EACH ROW EXECUTE FUNCTION sourcex_search_runs_append_only();
