#!/usr/bin/env node
// SEYVIXA TrustOS — reproducible end-to-end demo runner (Track 4; Blueprint Section 13 labels).
// Runs what can run on this machine, labels every step from its REAL result, and never fabricates a step:
//   LIVE-PREPROD / LIVE-PREVIEW  only when the step really ran against the live network (this script never signs or spends)
//   EMULATED                     real code run against a model of the chain/ledger
//   SIMULATED                    real code run on fixtures / deterministic fallbacks
//   BLOCKED                      cannot run here; the exact reason is printed
// Exit code: 1 if any step that ran failed. BLOCKED steps do not fail the run (they are reported, never "passed").
// Usage: node scripts/demo-e2e.mjs [--json]    (DATABASE_URL etc. are read as booleans only; values are never printed)

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const asJson = process.argv.includes("--json");
const results = [];
const log = (...a) => { if (!asJson) console.log(...a); };

const run = (args, cwd = ROOT) => spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 600_000 });
const tail = (r) => ((r.stdout || "") + (r.stderr || "")).trim().split(/\r?\n/).slice(-3).join(" | ").slice(0, 300);
const envSet = (n) => Boolean(process.env[n]) && !/^(fake-|REPLACE_ME)/.test(process.env[n]);
const record = (id, name, label, status, detail) => {
  results.push({ id, name, label, status, detail });
  log(`[${status.padEnd(7)}] ${id} ${name}  <${label}>  ${detail}`);
};

// S1 preflight (real script, real result; NOT READY is reported as BLOCKED with the failing checks).
{
  const r = run([path.join(ROOT, "scripts/demo-preflight.mjs")]);
  const failed = (r.stdout || "").split(/\r?\n/).filter((l) => l.startsWith("[FAIL]")).map((l) => l.slice(7).split(" — ")[0]);
  if (r.status === 0) record("S1", "Preflight (env, services, fingerprint, secret exclusions)", "SIMULATED", "RAN-OK", "READY");
  else record("S1", "Preflight (env, services, fingerprint, secret exclusions)", "BLOCKED", "BLOCKED", `NOT READY: ${failed.join("; ") || tail(r)}`);
}

// S2 local honesty gates (real scripts).
for (const [id, name, script] of [
  ["S2a", "Published receipt key fingerprint matches repo key", "scripts/verify-receipt-fingerprint.mjs"],
  ["S2b", "Secret scan of tracked files", "scripts/secret-scan.mjs"],
  ["S2c", "Interview-evidence honesty guard (genuine count, no unsupported claims)", "scripts/validate-interview-evidence.mjs"],
]) {
  const r = run([path.join(ROOT, script)]);
  record(id, name, "SIMULATED", r.status === 0 ? "RAN-OK" : "FAILED", tail(r));
}

// S3..S5 real test suites; labels say what the suite models, not what the real network did.
const suites = [
  ["S3", "Prompt injection in supplier text + BudgetGuard/scope denial (TrustArena adversarial suite)", "SIMULATED", "services/agents/src/trust-arena/ws7-expanded-security.test.ts", ROOT],
  ["S4", "ActionTwin preview and owner UX checks (preview is NOT executed)", "SIMULATED", "apps/web/app/components/ws6-business-ux.test.ts", path.join(ROOT, "apps/web")],
  ["S5", "Refund lifecycle library: destination pin, fee cap, exclusivity (library + tests, not wired into the gateway route)", "EMULATED", "apps/api/src/refund-lifecycle.test.ts", path.join(ROOT, "apps/api")],
];
for (const [id, name, label, file, cwd] of suites) {
  const r = run(["--test", path.join(ROOT, file)], cwd);
  record(id, name, label, r.status === 0 ? "RAN-OK" : "FAILED", tail(r));
}

// S6 standalone verifier: genuine fixture verifies, tampered copy is REJECTED (fixture keys, no network).
{
  const dir = mkdtempSync(path.join(os.tmpdir(), "seyvixa-e2e-"));
  try {
    const fx = path.join(ROOT, "tools/verifier/fixtures/simulated-receipt-full.json");
    const key = JSON.parse(readFileSync(path.join(ROOT, "tools/verifier/fixtures/simulated-demo-public-key.json"), "utf8"));
    const cli = path.join(ROOT, "tools/verifier/src/cli.ts");
    const bad = JSON.parse(readFileSync(fx, "utf8"));
    bad.approved_action.total_lkr = "999999.00";
    const badPath = path.join(dir, "tampered.json");
    writeFileSync(badPath, JSON.stringify(bad));
    const t = run([cli, "--receipt", badPath, "--trusted-fingerprint", key.fingerprint, "--json"]);
    // Untouched fixture has no chain access here, so it must never come out VERIFIED.
    const g = run([cli, "--receipt", fx, "--trusted-fingerprint", key.fingerprint, "--json"]);
    const ok = t.status === 1;
    record("S6", "Standalone verifier: tampered receipt REJECTED (exit 1); untouched fixture offline", "SIMULATED", ok ? "RAN-OK" : "FAILED", `tampered exit=${t.status}; untouched exit=${g.status} (no chain access here, so no VERIFIED claim)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// S7 verifier refund amount bound (F6) tamper cases, real tests.
{
  const r = run(["--test", path.join(ROOT, "tools/verifier/src/verify.test.ts")], path.join(ROOT, "tools/verifier"));
  record("S7", "Verifier tamper suite incl. refund-amount bound (F6), mock chain reader", "SIMULATED", r.status === 0 ? "RAN-OK" : "FAILED", tail(r));
}

// S8 live Preprod lock/release/refund: this script never signs or spends. Report exactly what is missing.
{
  const need = ["BLOCKFROST_PROJECT_ID", "DATABASE_URL", "RECEIPT_SIGNING_PRIVATE_KEY"].filter((n) => !envSet(n));
  const reason = need.length
    ? `missing env: ${need.join(", ")}; also needs a funded Preprod wallet and a human CIP-30 wallet signature in the browser`
    : "env present, but the owner wallet signature is human-only; run the live runbook (docs/runbooks/cardano-live-refund-runbook.md), this script does not sign or spend";
  record("S8", "Live Cardano Preprod lock -> release/refund with real tx hashes", "BLOCKED", "BLOCKED", reason);
}

// S9 live Midnight Preview proof.
{
  const need = ["MIDNIGHT_INDEXER_URL", "MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS"].filter((n) => !envSet(n));
  record("S9", "Live Midnight Preview supplier-eligibility proof", "BLOCKED", "BLOCKED",
    need.length ? `missing env: ${need.join(", ")}; also needs a compiled contract + proof server + funded Preview wallet` : "env present but no verified ledger decoder is wired (PR #285/#289 scope); supplier eligibility stays Level 2 (simulated)");
}

const ran = results.filter((r) => r.status !== "BLOCKED");
const failed = results.filter((r) => r.status === "FAILED");
if (asJson) console.log(JSON.stringify({ node: process.version, results, ran: ran.length, failed: failed.length, blocked: results.length - ran.length }, null, 2));
else {
  log(`\nnode ${process.version}: ran ${ran.length}, failed ${failed.length}, blocked ${results.length - ran.length}`);
  log("Nothing above is LIVE: no step touched Preprod or Preview. BLOCKED steps are not passes.");
}
process.exit(failed.length ? 1 : 0);
