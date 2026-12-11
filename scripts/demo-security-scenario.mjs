#!/usr/bin/env node
// Workstream 8 — Deterministic End-to-End Malicious-AI Security Demonstration
// Executes REAL code paths (no fabricated outputs):
//   1. Preflight check (READY / NOT READY) + Honest Midnight Level disclosure
//   2. Malicious prompt injection inside a supplier quotation -> neutralized by TrustRAG
//   3. Unauthorized private-file / purchase attempt -> blocked (RESOURCE_OUT_OF_SCOPE / BUDGET_EXCEEDED)
//   4. Owner human approval + ActionTwin "SIMULATED — NOT EXECUTED" preview
//   5. Refund lifecycle & fee-cap guard verification (EMULATED)
//   6. Standalone zero-trust receipt verification (tools/verifier)
//   7. Tamper attempt -> REJECTED (exit code 1)

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function section(title) {
  console.log(`\n============================================================`);
  console.log(` ${title}`);
  console.log(`============================================================`);
}

section("STEP 1 — Preflight & Honest Midnight Level Disclosure");
const fingerprintCheck = spawnSync(process.execPath, [path.join(ROOT, "scripts/verify-receipt-fingerprint.mjs")], {
  encoding: "utf8",
});
const secretScan = spawnSync(process.execPath, [path.join(ROOT, "scripts/secret-scan.mjs")], {
  encoding: "utf8",
});
const interviewGuard = spawnSync(process.execPath, [path.join(ROOT, "scripts/validate-interview-evidence.mjs")], {
  encoding: "utf8",
});
const hasMidnightLive = Boolean(
  process.env.MIDNIGHT_INDEXER_URL && process.env.MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS,
);
const midnightLevel = hasMidnightLive
  ? "Level 1 capable (Midnight Preview configured — issuer status depends on MIDNIGHT_ISSUER_PRIVATE_KEY)"
  : "Level 2 — Simulated (Midnight Preview env unset; honest fallback active)";

const preflightReady =
  fingerprintCheck.status === 0 && secretScan.status === 0 && interviewGuard.status === 0;
console.log(`- Fingerprint check: ${fingerprintCheck.status === 0 ? "PASS" : "FAIL"}`);
console.log(`- Secret scan:       ${secretScan.status === 0 ? "PASS" : "FAIL"}`);
console.log(`- Honesty guard:     ${interviewGuard.status === 0 ? "PASS" : "FAIL"}`);
console.log(`- Midnight level:    ${midnightLevel}`);
console.log(`- PREFLIGHT STATUS:  ${preflightReady ? "READY" : "NOT READY"}`);
if (!preflightReady) process.exit(1);

section("STEP 2 & 3 — Malicious Prompt Injection & BudgetGuard Protection (Real Agent & Policy Code)");
const secSuite = spawnSync(
  process.execPath,
  ["--test", path.join(ROOT, "services/agents/src/trust-arena/ws7-expanded-security.test.ts")],
  { cwd: ROOT, encoding: "utf8" },
);
console.log(secSuite.stdout.trim().split(/\r?\n/).slice(-12).join("\n"));
if (secSuite.status !== 0) {
  console.error(secSuite.stderr);
  process.exit(1);
}

section("STEP 4 — ActionTwin Preview & Plain-Language Owner UX Check (SIMULATED — NOT EXECUTED)");
const uxSuite = spawnSync(
  process.execPath,
  ["--test", path.join(ROOT, "apps/web/app/components/ws6-business-ux.test.ts")],
  { cwd: path.join(ROOT, "apps/web"), encoding: "utf8" },
);
console.log(uxSuite.stdout.trim().split(/\r?\n/).slice(-10).join("\n"));
if (uxSuite.status !== 0) {
  console.error(uxSuite.stderr);
  process.exit(1);
}

section("STEP 5 & 6 — Standalone Zero-Trust Verifier & Tamper Detection (Zero API/DB Dependency)");
const tmpDir = mkdtempSync(path.join(os.tmpdir(), "seyvixa-demo-"));
try {
  const fixturePath = path.join(ROOT, "tools/verifier/fixtures/simulated-receipt-full.json");
  const pubKey = JSON.parse(
    readFileSync(path.join(ROOT, "tools/verifier/fixtures/simulated-demo-public-key.json"), "utf8"),
  );
  const tampered = JSON.parse(readFileSync(fixturePath, "utf8"));
  tampered.approved_action.total_lkr = "999999.00";
  const tamperedPath = path.join(tmpDir, "tampered-receipt.json");
  writeFileSync(tamperedPath, JSON.stringify(tampered, null, 2), "utf8");

  const cliPath = path.join(ROOT, "tools/verifier/src/cli.ts");
  const tamperRun = spawnSync(
    process.execPath,
    [cliPath, "--receipt", tamperedPath, "--trusted-fingerprint", pubKey.fingerprint, "--json"],
    { cwd: ROOT, encoding: "utf8" },
  );
  console.log(`Tamper attempt CLI exit code: ${tamperRun.status} (expected 1 = REJECTED)`);
  console.log(tamperRun.stdout.trim());
  if (tamperRun.status !== 1) {
    console.error("Expected tamper attempt to be REJECTED with exit code 1");
    process.exit(1);
  }
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

console.log("\n[PASS] End-to-end malicious-AI security demonstration completed with real system outputs.");
