#!/usr/bin/env node
// Validates SME interview evidence integrity, D23 anonymisation, sample banners,
// and honest-claims guards across docs, README, pitch script, and UI strings.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REQUIRED_SAMPLE_BANNER =
  "⚠ SAMPLE / SIMULATED DATA — NOT A REAL INTERVIEW. Do not cite as customer evidence.";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+94[\s-]?\d{2}|0\d{2})[\s-]?\d{3}[\s-]?\d{4}/;
// Unsupported-validation claims. Any hit in a scanned file fails the build while the genuine interview count is 0.
const OVERCLAIM_PATTERNS = [
  /\b(we interviewed|interviews conducted|validated with (?:real )?smes|we spoke to [1-9]\d* owners)\b/i,
  /\b(?:interviewed|surveyed|spoke (?:to|with))\s+(?:\d+|several|many|multiple|a number of|dozens of)\s+(?:\w+\s+){0,3}(?:smes?|owners?|hoteliers|businesses|managers|guesthouses|hotels)\b/i,
  /\bvalidated\s+(?:by|with)\s+(?:real |genuine |local )?(?:smes?|customers|hotel owners|users|hoteliers)\b/i,
  /\b(?:customer|sme|market|user)\s+validation\s+(?:is\s+)?(?:complete|completed|confirmed|done|shows?)\b/i,
  /\b(?:sme|owner|interview(?:ee)?)\s+(?:feedback|interviews?|responses)\s+(?:confirm|confirmed|show|showed|validate|validated|prove|proved)\b/i,
  /\b\d+(?:\.\d+)?\s*(?:%|percent)\s+of\s+(?:the\s+)?(?:smes?|owners|interviewees|respondents)\b/i,
  /\b(?:smes?|owners|interviewees|hoteliers)\s+(?:told us|confirmed|said they would pay)\b/i,
];
const OVERCLAIM_RE = { test: (line) => OVERCLAIM_PATTERNS.some((re) => re.test(line)) };
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", ".claude", "dist", "coverage"]);
// Sample / simulated evidence is labelled and checked by its own rules above, so it is not scanned for overclaims.
const isSampleOrSimulated = (rel) => /(^|[\\/])(samples|simulated-interviews)([\\/]|$)/i.test(rel) || /(sample|simulated)/i.test(path.basename(rel));

export function validateInterviewEvidence(rootDir = ROOT) {
  const issues = [];
  const logPath = path.join(rootDir, "docs", "evidence", "interview-log.md");
  const summaryPath = path.join(rootDir, "docs", "evidence", "sme-discovery-summary.md");
  const sampleLogPath = path.join(rootDir, "docs", "evidence", "interview-log.sample.md");
  const sampleSummaryPath = path.join(rootDir, "docs", "evidence", "sme-discovery-summary.sample.md");

  const logText = readFileSync(logPath, "utf8");
  const summaryText = readFileSync(summaryPath, "utf8");

  // Count genuine logged rows in interview-log.md
  const rows = logText
    .split(/\r?\n/)
    .filter((line) => /^\|\s*\d+\s*\|/.test(line))
    .map((line) => line.split("|").slice(1, -1).map((c) => c.trim()));
  const genuineRows = rows.filter((cells) => cells.slice(1).some((c) => c.length > 0));
  const genuineCount = genuineRows.length;

  // (a) Check sample files and every sample entry carry the exact banner
  for (const sampleFile of [sampleLogPath, sampleSummaryPath]) {
    if (!existsSync(sampleFile)) {
      issues.push(`Missing required sample file: ${path.relative(rootDir, sampleFile)}`);
      continue;
    }
    const text = readFileSync(sampleFile, "utf8");
    const firstNonEmpty = text.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
    if (firstNonEmpty !== REQUIRED_SAMPLE_BANNER) {
      issues.push(`${path.relative(rootDir, sampleFile)} must start with exact sample banner.`);
    }
    if (EMAIL_RE.test(text)) issues.push(`D23 PII violation (email) in ${path.relative(rootDir, sampleFile)}`);
    if (PHONE_RE.test(text)) issues.push(`D23 PII violation (phone) in ${path.relative(rootDir, sampleFile)}`);

    if (sampleFile === sampleLogPath) {
      const sections = text.split(/^### Sample Entry /m).slice(1);
      if (sections.length < 8) {
        issues.push(`interview-log.sample.md must have at least 8 sample entries (found ${sections.length}).`);
      }
      sections.forEach((sec, idx) => {
        const lines = sec.split(/\r?\n/).slice(1);
        const firstLine = lines.find((l) => l.trim().length > 0)?.trim() ?? "";
        if (firstLine !== REQUIRED_SAMPLE_BANNER) {
          issues.push(`Sample entry #${idx + 1} in interview-log.sample.md is missing exact banner on its first line.`);
        }
      });
    }
  }

  // (d) Check genuine rows for D23 PII
  for (const cells of genuineRows) {
    const rowText = cells.join(" ");
    if (EMAIL_RE.test(rowText)) issues.push(`D23 violation: email detected in genuine interview row ${cells[0]}`);
    if (PHONE_RE.test(rowText)) issues.push(`D23 violation: phone detected in genuine interview row ${cells[0]}`);
  }

  // (b) & (c) Zero-genuine-interviews honesty guards
  if (genuineCount === 0) {
    if (!/Genuine interviews logged:\s*0/i.test(logText)) {
      issues.push("docs/evidence/interview-log.md must explicitly state 'Genuine interviews logged: 0'.");
    }
    if (!/NO GENUINE INTERVIEWS COMPLETED YET|Actual number of completed interviews:\*\*\s*`?0`?/i.test(summaryText)) {
      issues.push("docs/evidence/sme-discovery-summary.md must explicitly state 0 completed interviews.");
    }
    if (/LKR\s+158,700|LKR\s+19,837|LKR\s+3,857/.test(summaryText)) {
      issues.push("docs/evidence/sme-discovery-summary.md must not cite simulated sample totals as real findings.");
    }

    // Every top-level markdown file (README, STATUS, ...), docs/** markdown and UI source files are scanned.
    const scanFile = (full, rel) => {
      readFileSync(full, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          // Only lines that explicitly instruct omission of a quote are exempt. "pending" and similar words are NOT an exemption.
          if (/must be omitted|Do not cite/i.test(line)) return;
          if (OVERCLAIM_RE.test(line)) issues.push(`Honesty overclaim in ${rel}:${i + 1}: ${line.trim()}`);
        });
    };
    const scan = (dir, exts, skipTests) => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(full, exts, skipTests);
          continue;
        }
        const rel = path.relative(rootDir, full);
        if (!exts.test(entry.name) || isSampleOrSimulated(rel)) continue;
        if (skipTests && /\.test\.tsx?$/.test(entry.name)) continue;
        scanFile(full, rel);
      }
    };
    for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isFile() && /\.md$/.test(entry.name) && !isSampleOrSimulated(entry.name)) scanFile(path.join(rootDir, entry.name), entry.name);
    }
    scan(path.join(rootDir, "docs"), /\.md$/, false);
    scan(path.join(rootDir, "apps", "web"), /\.(ts|tsx|md)$/, true);
    scan(path.join(rootDir, "frontend"), /\.(ts|tsx|md)$/, true);
  }

  return { ok: issues.length === 0, genuineCount, issues };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = validateInterviewEvidence(ROOT);
  console.log(`Genuine interviews logged: ${res.genuineCount}`);
  if (!res.ok) {
    for (const issue of res.issues) console.error(`[FAIL] ${issue}`);
    process.exit(1);
  }
  console.log("[PASS] Interview evidence banners, D23 anonymisation, and honesty guards passed.");
}
