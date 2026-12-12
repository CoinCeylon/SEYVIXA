#!/usr/bin/env node
// Dependency audit gate. Fails on any high or critical advisory that is not in a time-boxed allowlist.
// An allowlist entry needs { id, reason, expires } and stops working after `expires` (so it cannot rot).
// Usage: node scripts/audit-gate.mjs [audit.json] [allowlist.json]   (runs `pnpm audit --json` if no file is given)
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BLOCKING = new Set(["high", "critical"]);

export function evaluateAudit(audit, allowlist, now = new Date()) {
  const problems = [];
  const notes = [];
  const entries = new Map();
  for (const e of allowlist) {
    if (!e || typeof e.id !== "string" || typeof e.reason !== "string" || e.reason.trim() === "" || Number.isNaN(Date.parse(e.expires))) {
      problems.push(`malformed allowlist entry: ${JSON.stringify(e)}`);
      continue;
    }
    entries.set(e.id, e);
  }
  const advisories = audit && typeof audit === "object" && audit.advisories && typeof audit.advisories === "object" ? audit.advisories : null;
  if (advisories === null) return { ok: false, problems: ["audit output has no advisories object (fail closed)"], notes };
  const used = new Set();
  for (const [id, a] of Object.entries(advisories)) {
    const sev = String(a.severity ?? "unknown").toLowerCase();
    if (!BLOCKING.has(sev)) continue;
    const ghsa = String(a.github_advisory_id ?? "");
    const entry = entries.get(id) ?? entries.get(ghsa);
    const label = `${sev} ${a.module_name} ${ghsa || id}: ${String(a.title ?? "").slice(0, 70)}`;
    if (!entry) {
      problems.push(`not allowlisted: ${label}`);
      continue;
    }
    used.add(entry.id);
    if (Date.parse(entry.expires) <= now.getTime()) problems.push(`allowlist entry expired ${entry.expires}: ${label}`);
    else notes.push(`allowlisted until ${entry.expires}: ${label}`);
  }
  for (const id of entries.keys()) if (!used.has(id)) notes.push(`unused allowlist entry (can be deleted): ${id}`);
  return { ok: problems.length === 0, problems, notes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [auditPath, allowPath = "scripts/audit-allowlist.json"] = process.argv.slice(2);
  let raw;
  if (auditPath) raw = readFileSync(auditPath, "utf8");
  else {
    const r = spawnSync("pnpm", ["audit", "--json"], { encoding: "utf8", shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024 });
    raw = r.stdout;
  }
  let audit;
  try {
    audit = JSON.parse(raw);
  } catch {
    console.error("[FAIL] could not parse audit output (fail closed)");
    process.exit(1);
  }
  const allowlist = JSON.parse(readFileSync(allowPath, "utf8"));
  const result = evaluateAudit(audit, allowlist);
  for (const n of result.notes) console.log(`[note] ${n}`);
  for (const p of result.problems) console.error(`[FAIL] ${p}`);
  console.log(result.ok ? "[PASS] no un-allowlisted high/critical advisories" : "[FAIL] audit gate");
  process.exit(result.ok ? 0 : 1);
}
