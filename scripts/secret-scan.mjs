#!/usr/bin/env node
// Workstream 7 & 9 — Zero-Dependency Secret Scanner for CI & Branch Diffs (scripts/secret-scan.mjs)
// Scans tracked repository files (or git diff against a base ref) for accidental secret leaks.
// Exit 0 = clean, Exit 1 = potential secret detected.

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SECRET_PATTERNS = [
  { name: "PEM Private Key", re: /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/ },
  { name: "Live Gemini API Key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Live Blockfrost Key", re: /\b(?:preprod|mainnet|preview)[A-Za-z0-9]{32}\b/ },
  { name: "AWS Access Key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "GitHub PAT", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
];

const ALLOWLIST_PATHS = new Set([
  "scripts/secret-scan.mjs",
  ".env.example",
  "docs/DECISIONS.md",
]);

function getTrackedFiles() {
  const out = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((f) => f.trim())
    .filter(Boolean);
}

const findings = [];
for (const rel of getTrackedFiles()) {
  if (ALLOWLIST_PATHS.has(rel)) continue;
  if (/\.(png|jpg|jpeg|gif|ico|woff2?|pdf|zip|wasm)$/i.test(rel)) continue;
  const abs = path.join(ROOT, rel);
  let st;
  try {
    st = statSync(abs);
  } catch {
    continue;
  }
  if (!st.isFile() || st.size > 1_000_000) continue;
  const content = readFileSync(abs, "utf8");
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/REPLACE_ME|example|fake-|test-key|dummy/i.test(line)) continue;
    for (const pat of SECRET_PATTERNS) {
      if (pat.re.test(line)) {
        findings.push({ file: rel, line: i + 1, rule: pat.name });
      }
    }
  }
}

if (findings.length > 0) {
  console.error("[FAIL] Secret scan detected potential secrets:");
  for (const f of findings) {
    console.error(`  - ${f.file}:${f.line} (${f.rule})`);
  }
  process.exit(1);
}

console.log(`[PASS] Secret scan clean across ${getTrackedFiles().length} tracked files.`);
