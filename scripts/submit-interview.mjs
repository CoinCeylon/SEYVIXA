#!/usr/bin/env node
// SEYVIXA TrustOS — Privacy-Safe Genuine Interview Submission CLI (D23, D84, Blueprint §15.2)
// Validates consent, D23 anonymisation, Q1–Q9 completeness, and anti-synthetic guards
// before inserting an anonymised row into docs/evidence/interview-log.md.
// Default mode is --dry-run (writes nothing). Pass --write only for genuine consented interviews.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateInterviewEvidence } from "./validate-interview-evidence.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+94[\s-]?\d{2}|0\d{2})[\s-]?\d{3}[\s-]?\d{4}/;
const NIC_RE = /\b(?:\d{9}[vVxX]|\d{12})\b/;
const HONORIFIC_NAME_RE = /\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][a-z]+/;
const SYNTHETIC_RE = /SYNTHETIC SAMPLE DATA|SAMPLE\s*\/\s*SIMULATED DATA|Not applicable\s*[—-]\s*synthetic sample/i;
const FORBIDDEN_PII_KEYS = new Set(["name", "full_name", "participant_name", "phone", "mobile", "email", "business_name", "hotel_name", "address"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeCell(value) {
  return String(value ?? "not given")
    .replace(/\|/g, "/")
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "not given";
}

export function validateGenuineInterviewSubmission(record) {
  const errors = [];
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return { ok: false, errors: ["Input must be a JSON object."] };
  }

  for (const key of Object.keys(record)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      errors.push(`D23 violation: forbidden PII field "${key}" must not be included.`);
    }
  }

  if (!["I1", "I2", "I3"].includes(record.task_id)) {
    errors.push('task_id must be one of "I1", "I2", or "I3".');
  }
  if (typeof record.date !== "string" || !DATE_RE.test(record.date.trim())) {
    errors.push("date must be in YYYY-MM-DD format.");
  }
  if (typeof record.role !== "string" || record.role.trim().length < 2) {
    errors.push("role must be a non-empty string (e.g. 'Owner', 'Accountant').");
  }
  if (typeof record.business_type !== "string" || record.business_type.trim().length < 2) {
    errors.push("business_type must be a non-empty string (e.g. 'small hotel', '12-room guesthouse').");
  }

  // Strict consent checks (Blueprint §15.2 / I2 Step 2)
  if (record.notes_permission !== true) {
    errors.push("Explicit consent required: notes_permission must be true before logging notes.");
  }
  if (typeof record.quote_permission !== "boolean") {
    errors.push("quote_permission must be a boolean (true or false).");
  }
  const quoteStr = typeof record.quote === "string" ? record.quote.trim() : "not given";
  const hasQuote = quoteStr.length > 0 && !/^not given$/i.test(quoteStr);
  if (hasQuote && record.quote_permission !== true) {
    errors.push("Quote consent required: cannot record a quote when quote_permission is false.");
  }

  // All 9 official Blueprint §15.2 questions must be present
  for (let i = 1; i <= 9; i++) {
    const val = record[`q${i}`];
    if (typeof val !== "string" || val.trim().length === 0) {
      errors.push(`Question q${i} is required (use "not given" if the participant did not answer).`);
    }
  }

  // Scan all string values for D23 PII or synthetic sample markers
  for (const [k, v] of Object.entries(record)) {
    if (typeof v !== "string") continue;
    if (EMAIL_RE.test(v)) errors.push(`D23 PII violation: email address detected in "${k}".`);
    if (PHONE_RE.test(v)) errors.push(`D23 PII violation: phone number detected in "${k}".`);
    if (NIC_RE.test(v)) errors.push(`D23 PII violation: national ID / 12-digit identifier detected in "${k}".`);
    if (HONORIFIC_NAME_RE.test(v)) errors.push(`D23 PII violation: personal name pattern detected in "${k}".`);
    if (SYNTHETIC_RE.test(v)) errors.push(`Contamination blocked: synthetic sample marker detected in "${k}".`);
  }

  return { ok: errors.length === 0, errors };
}

export function applyInterviewSubmission(record, options = {}) {
  const rootDir = options.rootDir ?? ROOT;
  const write = options.write === true;

  const check = validateGenuineInterviewSubmission(record);
  if (!check.ok) return { ok: false, errors: check.errors };

  const logPath = path.join(rootDir, "docs", "evidence", "interview-log.md");
  const original = readFileSync(logPath, "utf8");
  const lines = original.split(/\r?\n/);

  const roleAndBusiness = sanitizeCell(`${record.role.trim()}, ${record.business_type.trim()}`);
  const currentProcess = sanitizeCell(record.q1);
  const painPoints = sanitizeCell(record.q3);
  const incidentCost = sanitizeCell(record.incident_cost_lkr ?? record.q7);
  const wouldPay = sanitizeCell(record.willingness_to_pay_lkr ?? record.q8);
  const wouldUseAi = sanitizeCell(record.q5);
  const sameControls = sanitizeCell(record.q9);
  const quote = record.quote_permission && typeof record.quote === "string" && record.quote.trim()
    ? sanitizeCell(record.quote)
    : "not given";

  // Find first empty table slot "| N | | | | | | | | |" or append next row
  let targetRowIdx = -1;
  let assignedNum = 0;
  let maxNum = 0;
  let lastTableIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\|\s*(\d+)\s*\|(.*)$/);
    if (!m) continue;
    const num = Number(m[1]);
    if (num > maxNum) maxNum = num;
    lastTableIdx = i;
    const cells = lines[i].split("|").slice(1, -1).map((c) => c.trim());
    const isEmpty = cells.slice(1).every((c) => c.length === 0);
    if (isEmpty && targetRowIdx === -1) {
      targetRowIdx = i;
      assignedNum = num;
    }
  }

  if (targetRowIdx === -1) {
    assignedNum = maxNum + 1;
  }

  const newRow = `| ${assignedNum} | ${roleAndBusiness} | ${currentProcess} | ${painPoints} | ${incidentCost} | ${wouldPay} | ${wouldUseAi} | ${sameControls} | ${quote} |`;

  if (targetRowIdx !== -1) {
    lines[targetRowIdx] = newRow;
  } else if (lastTableIdx !== -1) {
    lines.splice(lastTableIdx + 1, 0, newRow);
  } else {
    return { ok: false, errors: ["Could not locate Evidence Log table in docs/evidence/interview-log.md."] };
  }

  // Recompute genuine count
  const genuineCount = lines
    .filter((l) => /^\|\s*\d+\s*\|/.test(l))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .filter((cells) => cells.slice(1).some((c) => c.length > 0)).length;

  let updated = lines.join("\n").replace(
    /\*\*Genuine interviews logged:\s*\d+\*\*/,
    `**Genuine interviews logged: ${genuineCount}**`,
  );

  const noteBlock = [
    "",
    `### Genuine Interview #${assignedNum} (${record.task_id}, ${record.date.trim()})`,
    `- **Role & business type:** ${roleAndBusiness}`,
    `- **Permission to take notes:** Yes`,
    `- **Permission to quote:** ${record.quote_permission ? "Yes" : "No"}`,
    `- **Q2 (Approval & limits):** ${sanitizeCell(record.q2)}`,
    `- **Q4 (Data AI must never see):** ${sanitizeCell(record.q4)}`,
    `- **Q6 (Audit/dispute evidence):** ${sanitizeCell(record.q6)}`,
  ].join("\n");

  const sampleHeadingIdx = updated.indexOf("## Simulated sample data");
  if (sampleHeadingIdx !== -1) {
    updated = `${updated.slice(0, sampleHeadingIdx).trimEnd()}\n${noteBlock}\n\n${updated.slice(sampleHeadingIdx)}`;
  } else {
    updated = `${updated.trimEnd()}\n${noteBlock}\n`;
  }

  if (write) {
    writeFileSync(logPath, updated, "utf8");
    const postCheck = validateInterviewEvidence(rootDir);
    if (!postCheck.ok) {
      writeFileSync(logPath, original, "utf8");
      return { ok: false, errors: ["Post-write validation failed (reverted):", ...postCheck.issues] };
    }
  }

  return { ok: true, dryRun: !write, rowNumber: assignedNum, genuineCount, formattedRow: newRow };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf("--input");
  const write = args.includes("--write");
  if (inputIdx === -1 || !args[inputIdx + 1]) {
    console.error("Usage: node scripts/submit-interview.mjs --input <local-json-file> [--write]");
    process.exit(1);
  }
  const raw = JSON.parse(readFileSync(args[inputIdx + 1], "utf8"));
  const res = applyInterviewSubmission(raw, { rootDir: ROOT, write });
  if (!res.ok) {
    for (const err of res.errors) console.error(`[REFUSED] ${err}`);
    process.exit(1);
  }
  console.log(
    res.dryRun
      ? `[DRY-RUN PASS] Validated row #${res.rowNumber} (would set genuine count to ${res.genuineCount}). Pass --write to record.`
      : `[WRITTEN & VERIFIED] Recorded genuine interview row #${res.rowNumber} (genuine count: ${res.genuineCount}).`,
  );
}
