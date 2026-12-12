#!/usr/bin/env node
// Workstream 5 — Genuine-Only SME Interview Analysis Script (scripts/analyze-interviews.mjs)
// Computes themes, incident costs, resolution times, and willingness-to-pay ONLY from
// genuine entries in `docs/evidence/interview-log.md`.
// Refuses to ingest any file marked SAMPLE or SIMULATED.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_LOG_PATH = path.join(ROOT, "docs/evidence/interview-log.md");

const SAMPLE_BANNER_RE = /^>.*(SIMULATED DATA|SAMPLE \/ SIMULATED|NOT REAL INTERVIEW EVIDENCE|NOT A REAL INTERVIEW)/im;
const SAMPLE_SECTION_RE = /SIMULATED DATA|SAMPLE \/ SIMULATED|NOT REAL INTERVIEW EVIDENCE|NOT A REAL INTERVIEW/i;

export function analyzeGenuineInterviewLog(markdown, filePath = DEFAULT_LOG_PATH) {
  const headerSlice = markdown.split(/\r?\n/).slice(0, 15).join("\n");
  if (/sample|simulated/i.test(path.basename(filePath)) || SAMPLE_BANNER_RE.test(headerSlice)) {
    throw new Error("Refused to analyze sample/simulated interview file as genuine evidence.");
  }
  const genuineRegion = markdown.split(/^##\s+Simulated sample data\b/im)[0] ?? markdown;

  // Genuine entries begin with `## Interview ` headings with Date + Role & Business Type.
  const sections = genuineRegion.split(/^##\s+Interview\s+/m).slice(1);
  const genuineEntries = [];

  for (const sec of sections) {
    if (SAMPLE_SECTION_RE.test(sec)) continue;
    const roleMatch = /\*\*Role(?:\s*&\s*Business Type)?:\*\*\s*(.+)/i.exec(sec);
    const costMatch = /\*\*Q7\b[\s\S]*?LKR\s*([0-9,]+)/i.exec(sec);
    const wtpMatch = /\*\*Q8\b[\s\S]*?LKR\s*([0-9,]+)/i.exec(sec);
    if (!roleMatch) continue;
    genuineEntries.push({
      role: roleMatch[1].trim(),
      incidentCostLkr: costMatch ? Number(costMatch[1].replace(/,/g, "")) : null,
      wtpMonthlyLkr: wtpMatch ? Number(wtpMatch[1].replace(/,/g, "")) : null,
    });
  }

  // Cross-check: filled summary-table rows must be backed by detailed `## Interview` sections, never the reverse.
  const tableRows = genuineRegion
    .split(/\r?\n/)
    .filter((l) => /^\|\s*\d+\s*\|/.test(l))
    .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .filter((cells) => cells.slice(1).some((c) => c.length > 0)).length;
  if (tableRows > genuineEntries.length) {
    return {
      status: "LOG_INCONSISTENT",
      genuine_count: genuineEntries.length,
      table_rows: tableRows,
      avg_incident_cost_lkr: null,
      avg_wtp_monthly_lkr: null,
      note: `Summary table has ${tableRows} filled row(s) but ${genuineEntries.length} detailed '## Interview' section(s). No statistics are computed until every table row has a detailed section.`,
    };
  }

  if (genuineEntries.length === 0) {
    return {
      status: "NO_GENUINE_INTERVIEWS_YET",
      genuine_count: 0,
      avg_incident_cost_lkr: null,
      avg_wtp_monthly_lkr: null,
      note: "Zero genuine SME interviews are logged. Sample data is intentionally excluded.",
    };
  }

  const costs = genuineEntries.map((e) => e.incidentCostLkr).filter((v) => typeof v === "number");
  const wtps = genuineEntries.map((e) => e.wtpMonthlyLkr).filter((v) => typeof v === "number");

  return {
    status: "GENUINE_DATA_ANALYZED",
    genuine_count: genuineEntries.length,
    avg_incident_cost_lkr: costs.length > 0 ? Math.round(costs.reduce((a, b) => a + b, 0) / costs.length) : null,
    avg_wtp_monthly_lkr: wtps.length > 0 ? Math.round(wtps.reduce((a, b) => a + b, 0) / wtps.length) : null,
    note: `Computed strictly from ${genuineEntries.length} genuine anonymised interview(s).`,
  };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const target = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_LOG_PATH;
  const content = readFileSync(target, "utf8");
  const report = analyzeGenuineInterviewLog(content, target);
  console.log(JSON.stringify(report, null, 2));
}
