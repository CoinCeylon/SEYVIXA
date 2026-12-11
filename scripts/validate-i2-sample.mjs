#!/usr/bin/env node
// Validates the I2 synthetic sample fixture (docs/evidence/samples/I2-sample-interview.md)
// without weakening official evidence validation (scripts/validate-interview-evidence.mjs).

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REQUIRED_SYNTHETIC_BANNER =
  "SYNTHETIC SAMPLE DATA — NOT A REAL INTERVIEW. NOT VALID FOR RESEARCH EVIDENCE.";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+94[\s-]?\d{2}|0\d{2})[\s-]?\d{3}[\s-]?\d{4}/;

export function validateI2SampleFixture(rootDir = ROOT) {
  const issues = [];
  const samplePath = path.join(rootDir, "docs", "evidence", "samples", "I2-sample-interview.md");
  const officialLogPath = path.join(rootDir, "docs", "evidence", "interview-log.md");

  if (!existsSync(samplePath)) {
    return { ok: false, issues: [`Missing sample fixture: ${path.relative(rootDir, samplePath)}`] };
  }

  const text = readFileSync(samplePath, "utf8");
  const firstNonEmpty = text.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";

  // 1. Prominent synthetic warning banner
  if (firstNonEmpty !== REQUIRED_SYNTHETIC_BANNER) {
    issues.push("Sample fixture must start with the exact synthetic sample warning banner.");
  }

  // 2. Consent must not be falsely represented
  if (!/Permission for Notes:\*\*\s*Not applicable\s*[—-]\s*synthetic sample/i.test(text)) {
    issues.push("Permission for Notes must explicitly state 'Not applicable — synthetic sample'.");
  }
  if (!/Permission to Quote:\*\*\s*Not applicable\s*[—-]\s*synthetic sample/i.test(text)) {
    issues.push("Permission to Quote must explicitly state 'Not applicable — synthetic sample'.");
  }

  // 3. All nine official questions present and strictly in order Q1..Q9
  let lastIndex = -1;
  for (let q = 1; q <= 9; q++) {
    const marker = `**Q${q}.`;
    const idx = text.indexOf(marker);
    if (idx === -1) {
      issues.push(`Missing official question Q${q}.`);
    } else if (idx <= lastIndex) {
      issues.push(`Question Q${q} is out of order.`);
    } else {
      lastIndex = idx;
    }
  }

  // 4. Missing answers (Q7, Q8, Quote) must use 'not given'
  const q7Block = text.match(/\*\*Q7\.[\s\S]*?(?=\*\*Q8\.)/)?.[0] ?? "";
  const q8Block = text.match(/\*\*Q8\.[\s\S]*?(?=\*\*Q9\.)/)?.[0] ?? "";
  const quoteBlock = text.match(/## Interview Quote[\s\S]*?(?=---|$)/)?.[0] ?? "";
  if (!/\bnot given\b/i.test(q7Block)) issues.push("Q7 must record 'not given' for missing cost/time.");
  if (!/\bnot given\b/i.test(q8Block)) issues.push("Q8 must record 'not given' for missing willingness-to-pay.");
  if (!/\bnot given\b/i.test(quoteBlock)) issues.push("Interview Quote must record 'not given'.");

  // 5. D23 anonymisation (no emails or phone numbers)
  if (EMAIL_RE.test(text)) issues.push("D23 violation: email address detected in I2 sample fixture.");
  if (PHONE_RE.test(text)) issues.push("D23 violation: phone number detected in I2 sample fixture.");

  // 6. Official interview-log.md must never contain synthetic sample data
  if (existsSync(officialLogPath)) {
    const officialLog = readFileSync(officialLogPath, "utf8");
    const tableRows = officialLog
      .split(/\r?\n/)
      .filter((line) => /^\|\s*\d+\s*\|/.test(line))
      .join("\n");
    if (/10-room guesthouse|SYNTHETIC SAMPLE DATA|Not applicable — synthetic sample/i.test(tableRows)) {
      issues.push("Official docs/evidence/interview-log.md table contains synthetic I2 sample data.");
    }
  }

  return { ok: issues.length === 0, issues };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = validateI2SampleFixture(ROOT);
  if (!res.ok) {
    for (const issue of res.issues) console.error(`[FAIL] ${issue}`);
    process.exit(1);
  }
  console.log("[PASS] I2 synthetic sample fixture validated (9 questions in order, D23 clean, isolated from official log).");
}
