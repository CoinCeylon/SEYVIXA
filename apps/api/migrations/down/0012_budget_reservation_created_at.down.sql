-- Manual rollback for 0012. Not run by scripts/migrate.mjs. Idempotent. Deploy code that does not read
-- budget_reservations.created_at BEFORE running this. After it, also delete the bookkeeping row so a later
-- `pnpm migrate` re-applies 0012:
--   DELETE FROM schema_migrations WHERE filename = '0012_budget_reservation_created_at.sql';
DROP INDEX IF EXISTS budget_reservations_created_at_idx;
ALTER TABLE budget_reservations DROP COLUMN IF EXISTS created_at;
