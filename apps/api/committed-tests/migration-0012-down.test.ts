// Migration 0012 rollback (task 1C, Blueprint 6.4): apply every migration to a throwaway database, insert a
// reservation, run the down script, then re-apply 0012. Uses its own scratch database, never the shared one.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";
import pg from "pg";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const SCRATCH = `seyvixa_mig0012_${process.pid}_${Date.now()}`;
const UP = "0012_budget_reservation_created_at.sql";
const DOWN = path.join("down", "0012_budget_reservation_created_at.down.sql");
const withDb = (name: string) => {
  const u = new URL(DATABASE_URL);
  u.pathname = `/${name}`;
  return u.toString();
};

describe("migration 0012 down script", () => {
  let admin: InstanceType<typeof pg.Client>;
  let db: InstanceType<typeof pg.Client>;
  const hasColumn = async () =>
    (await db.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'budget_reservations' AND column_name = 'created_at'")).rows.length === 1;
  const hasIndex = async () => (await db.query("SELECT 1 FROM pg_indexes WHERE indexname = 'budget_reservations_created_at_idx'")).rows.length === 1;

  before(async () => {
    admin = new pg.Client({ connectionString: DATABASE_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${SCRATCH}"`);
    db = new pg.Client({ connectionString: withDb(SCRATCH) });
    await db.connect();
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) await db.query(await readFile(path.join(dir, f), "utf8"));
  });

  after(async () => {
    await db?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${SCRATCH}"`);
    await admin?.end();
  });

  test("the forward migration runner ignores the down file (only top-level *.sql files are applied)", async () => {
    const top = (await readdir(dir)).filter((f) => f.endsWith(".sql"));
    assert.ok(top.includes(UP));
    assert.equal(top.some((f) => f.includes(".down.")), false);
  });

  test("up adds the column and index; down removes them; other data is intact; re-up works", async () => {
    assert.equal(await hasColumn(), true);
    assert.equal(await hasIndex(), true);

    const owner = (await db.query("INSERT INTO users (name, role) VALUES ('Mig Owner', 'owner') RETURNING id")).rows[0]!.id;
    const agent = (await db.query("INSERT INTO agents (name, status) VALUES ('Mig Agent', 'ACTIVE') RETURNING id")).rows[0]!.id;
    const proc = (await db.query("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Mig', 1000.00, 'OPEN') RETURNING id", [owner])).rows[0]!.id;
    await db.query("INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key) VALUES ($1, $2, 123.45, 'RESERVED', 'mig-k1')", [proc, agent]);
    const before = (await db.query("SELECT created_at FROM budget_reservations WHERE idempotency_key = 'mig-k1'")).rows[0]!.created_at as Date;
    assert.ok(before instanceof Date);

    const down = await readFile(path.join(dir, DOWN), "utf8");
    await db.query(down);
    assert.equal(await hasColumn(), false, "column dropped");
    assert.equal(await hasIndex(), false, "index dropped");
    const row = (await db.query("SELECT procurement_id, agent_id, amount::text AS amount, status, idempotency_key FROM budget_reservations WHERE idempotency_key = 'mig-k1'")).rows[0]!;
    assert.deepEqual(row, { procurement_id: proc, agent_id: agent, amount: "123.45", status: "RESERVED", idempotency_key: "mig-k1" });

    await db.query(down); // idempotent: a second run is a no-op, not an error

    await db.query(await readFile(path.join(dir, UP), "utf8"));
    assert.equal(await hasColumn(), true, "re-applied cleanly");
    assert.equal(await hasIndex(), true);
    const after = (await db.query("SELECT created_at FROM budget_reservations WHERE idempotency_key = 'mig-k1'")).rows[0]!.created_at as Date;
    assert.ok(after instanceof Date && after.getTime() >= before.getTime(), "existing row gets the re-apply time");
  });
});
