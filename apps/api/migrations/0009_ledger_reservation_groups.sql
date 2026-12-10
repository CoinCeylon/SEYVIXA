-- PR #203 Security Remediation (VULN-2) — Additive Migration 0009
-- Adds independent `reservation_group_id` to `budget_ledger_entries` so multiple distinct
-- reservations for the same procurement_id on one ledger are tracked independently and
-- releasing one reservation only returns that reservation's amount to available balance.

ALTER TABLE budget_ledger_entries
  ADD COLUMN IF NOT EXISTS reservation_group_id uuid;

CREATE INDEX IF NOT EXISTS budget_ledger_entries_group_idx
  ON budget_ledger_entries (ledger_id, reservation_group_id, created_at ASC, id ASC);
