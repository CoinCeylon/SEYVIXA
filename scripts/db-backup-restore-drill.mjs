#!/usr/bin/env node
// Workstream 9 — Tested PostgreSQL Backup & Restore Drill (scripts/db-backup-restore-drill.mjs)
// Runs a real pg_dump + restore into a disposable database inside Docker container `seyvixa-db-1`,
// verifies table count parity, drops the temporary database, and reports real measured timings.

import { execFileSync } from "node:child_process";

const CONTAINER = process.env.PG_DOCKER_CONTAINER || "seyvixa-db-1";
const PG_USER = process.env.PG_DOCKER_USER || "seyvixa";
const SOURCE_DB = process.env.DRILL_SOURCE_DB || "seyvixa_hardening_test";
const TARGET_DB = `seyvixa_restore_drill_${Date.now()}`;

function dockerExec(args, input) {
  return execFileSync("docker", ["exec", ...(input !== undefined ? ["-i"] : []), CONTAINER, ...args], {
    encoding: "utf8",
    input,
    maxBuffer: 50 * 1024 * 1024,
  });
}

const started = Date.now();
let dumpSql = "";
try {
  // 1. Count source tables
  const srcTables = Number(
    dockerExec([
      "psql", "-U", PG_USER, "-d", SOURCE_DB, "-tAc",
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'",
    ]).trim(),
  );

  // 2. Real pg_dump
  const tDump0 = Date.now();
  dumpSql = dockerExec(["pg_dump", "-U", PG_USER, "-d", SOURCE_DB, "--no-owner", "--no-privileges"]);
  const dumpMs = Date.now() - tDump0;

  // 3. Create disposable target DB & restore
  dockerExec(["psql", "-U", PG_USER, "-d", "postgres", "-c", `CREATE DATABASE ${TARGET_DB};`]);
  const tRestore0 = Date.now();
  dockerExec(["psql", "-U", PG_USER, "-d", TARGET_DB, "-v", "ON_ERROR_STOP=1"], dumpSql);
  const restoreMs = Date.now() - tRestore0;

  // 4. Verify restored table parity
  const dstTables = Number(
    dockerExec([
      "psql", "-U", PG_USER, "-d", TARGET_DB, "-tAc",
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'",
    ]).trim(),
  );

  if (srcTables !== dstTables || dstTables === 0) {
    throw new Error(`Table count mismatch: source=${srcTables}, restored=${dstTables}`);
  }

  console.log(
    JSON.stringify(
      {
        status: "PASS",
        container: CONTAINER,
        source_db: SOURCE_DB,
        restored_db_verified_and_dropped: TARGET_DB,
        public_table_count: dstTables,
        dump_bytes: Buffer.byteLength(dumpSql, "utf8"),
        dump_ms: dumpMs,
        restore_ms: restoreMs,
        total_ms: Date.now() - started,
        executed_at: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  try {
    dockerExec(["psql", "-U", PG_USER, "-d", "postgres", "-c", `DROP DATABASE IF EXISTS ${TARGET_DB};`]);
  } catch {
    // ignore cleanup error if DB was never created
  }
}
