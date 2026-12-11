#!/usr/bin/env node
// SEYVIXA TrustOS — Demo Pre-Flight Check (scripts/demo-preflight.mjs)
// Checks local services, env presence (booleans only — NEVER prints secret values),
// published receipt fingerprint, .dockerignore rules, and SME interview evidence guards.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function runScript(relPath) {
  const r = spawnSync(process.execPath, [path.join(ROOT, relPath)], { encoding: "utf8" });
  return { ok: r.status === 0, summary: (r.stdout || r.stderr || "").trim().split(/\r?\n/).pop() ?? "" };
}

async function checkHttp(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return { ok: r.status < 500, detail: `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

const checks = [
  { name: "Receipt key fingerprint consistency", ...runScript("scripts/verify-receipt-fingerprint.mjs") },
  { name: ".dockerignore secret exclusions", ...runScript("scripts/check-dockerignore.mjs") },
  { name: "SME interview evidence & honesty guard", ...runScript("scripts/validate-interview-evidence.mjs") },
  { name: "Env: DATABASE_URL set", ok: Boolean(process.env.DATABASE_URL), detail: "boolean check only" },
  { name: "Env: DEMO_OWNER_LOGIN & PASSWORD set", ok: Boolean(process.env.DEMO_OWNER_LOGIN && process.env.DEMO_OWNER_PASSWORD), detail: "boolean check only" },
  { name: "Env: BLOCKFROST_PROJECT_ID set (Preprod)", ok: Boolean(process.env.BLOCKFROST_PROJECT_ID && !process.env.BLOCKFROST_PROJECT_ID.startsWith("fake-")), detail: "boolean check only" },
  { name: "Env: RECEIPT_SIGNING_PRIVATE_KEY set", ok: Boolean(process.env.RECEIPT_SIGNING_PRIVATE_KEY && !process.env.RECEIPT_SIGNING_PRIVATE_KEY.startsWith("REPLACE_ME")), detail: "boolean check only" },
  { name: "Optional Env: GEMINI_API_KEY", ok: true, detail: process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.startsWith("REPLACE_ME") ? "configured (LIVE AI)" : "unset (DETERMINISTIC FALLBACK)" },
  { name: "Optional Env: SERPER_API_KEY", ok: true, detail: process.env.SERPER_API_KEY && !process.env.SERPER_API_KEY.startsWith("REPLACE_ME") ? "configured (LIVE SourceX)" : "unset (CACHED/FALLBACK)" },
  { name: "Optional Env: MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS", ok: true, detail: process.env.MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS ? "configured (Level 1 capable)" : "unset (Level 2 Simulated)" },
  { name: "Service: Gateway API (127.0.0.1:4000)", ...(await checkHttp("http://127.0.0.1:4000/api/procurements/40000000-0000-4000-8000-000000000001")) },
  { name: "Service: Web Console (127.0.0.1:3000/workspace)", ...(await checkHttp("http://127.0.0.1:3000/workspace")) },
];

let ready = true;
for (const c of checks) {
  const status = c.ok ? "[PASS]" : "[FAIL]";
  if (!c.ok) ready = false;
  console.log(`${status} ${c.name} — ${c.detail ?? c.summary ?? ""}`);
}

console.log(ready ? "\nDEMO PRE-FLIGHT: READY" : "\nDEMO PRE-FLIGHT: NOT READY (fix [FAIL] items above)");
process.exit(ready ? 0 : 1);
