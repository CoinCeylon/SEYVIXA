-- 0012 (task 1C, Blueprint 6.4): why this migration exists, and why it is safe.
--   Why: the owner-level MONTHLY limit sums an owner's RESERVED + COMMITTED reservations per Asia/Colombo calendar
--        month. budget_reservations had no timestamp at all, so that window could not be computed from the data.
--   Additive: one new column with a DEFAULT (NOT NULL DEFAULT now()) plus one index. No existing column, constraint or
--        row value is changed or rewritten. Code that does not read created_at is unaffected.
--   Existing rows: they receive the time this migration ran, so on an existing database they count toward the month in
--        which it ran (documented in the PR; a backfill from policy_events is not possible for every row).
--   Reversible: migrations/down/0012_budget_reservation_created_at.down.sql drops the index and the column. It is NOT
--        applied by scripts/migrate.mjs (that script reads only top-level *.sql files). Roll the application code back
--        first: services/budget guard reads created_at when an owner limit is configured.
--        Tested by committed-tests/migration-0012-down.test.ts (up, insert, down, re-up on a scratch database).
-- 1C (Blueprint 6.4): owner-level monthly limit needs the time a reservation was made. Additive and reversible
-- (DROP COLUMN). Rows that exist when this runs get the migration time, so on an existing database they count
-- toward the month in which the migration ran; reservations made afterwards carry their real creation time.
ALTER TABLE budget_reservations ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX budget_reservations_created_at_idx ON budget_reservations (created_at);
