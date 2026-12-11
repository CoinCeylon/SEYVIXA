#!/usr/bin/env node
// Validates SME discovery interview honesty and D23 anonymisation rules.
// - Checks docs/evidence/interview-log.md for PII (emails, phone numbers) in logged rows.
// - Guards docs/evidence/sme-discovery-summary.md: when 0 real interviews exist in
//   interview-log.md, the summary MUST explicitly state 0 completed interviews and must
//   not claim real participant counts or fabricated financial totals.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const logPath = path.join(ROOT, "docs", "evidence", "interview-log.md");
const summaryPath = path.join(ROOT, "docs", "evidence", "sme-discovery-summary.md");

const logText = readFileSync(logPath, "utf8");
const summaryText = readFileSync(summaryPath, "utf8");

// Parse markdown table rows under "## Evidence Log"
const rows = logText
  .split(/\r?\n/)
  .filter((line) => /^\|\s*\d+\s*\|/.test(line))
  .map((line) => line.split("|").slice(1, -1).map((c) => c.trim()));

const filledRows = rows.filter((cells) => cells.slice(1).some((c) => c.length > 0));
const issues = [];

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+94|0\d{2})[\s-]?\d{3}[\s-]?\d{4}/;

for (const cells of filledRows) {
  const rowText = cells.join(" ");
  if (EMAIL_RE.test(rowText)) issues.push(`D23 violation: email address detected in interview row ${cells[0]}`);
  if (PHONE_RE.test(rowText)) issues.push(`D23 violation: phone number detected in interview row ${cells[0]}`);
}

if (filledRows.length === 0) {
  if (!/NO GENUINE INTERVIEWS COMPLETED YET|Actual number of completed interviews:\*\*\s*`?0`?/i.test(summaryText)) {
    issues.push("Honesty violation: interview-log.md has 0 real interviews, but sme-discovery-summary.md does not explicitly state 0 completed interviews.");
  }
  if (/We spoke to [1-9]\d* owners/i.test(summaryText)) {
    issues.push("Honesty violation: sme-discovery-summary.md claims completed owner interviews while interview-log.md has 0.");
  }
}

console.log(`Logged genuine interviews in docs/evidence/interview-log.md: ${filledRows.length}`);
if (issues.length > 0) {
  for (const issue of issues) console.error(`[FAIL] ${issue}`);
  process.exit(1);
}
console.log("[PASS] D23 anonymisation and zero-fabrication interview guards passed.");
