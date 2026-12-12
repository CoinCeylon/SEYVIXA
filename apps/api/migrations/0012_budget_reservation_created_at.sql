-- 1C (Blueprint 6.4): owner-level monthly limit needs the time a reservation was made. Additive and reversible
-- (DROP COLUMN). Rows that exist when this runs get the migration time, so on an existing database they count
-- toward the month in which the migration ran; reservations made afterwards carry their real creation time.
ALTER TABLE budget_reservations ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX budget_reservations_created_at_idx ON budget_reservations (created_at);
