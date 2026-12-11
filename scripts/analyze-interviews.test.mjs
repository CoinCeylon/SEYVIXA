// Workstream 5 — Tests for genuine-only interview analyzer
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { analyzeGenuineInterviewLog } from "./analyze-interviews.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("WS5 — Genuine-Only SME Interview Analyzer", () => {
  it("reports 0 genuine interviews on the official docs/evidence/interview-log.md", () => {
    const logPath = path.join(ROOT, "docs/evidence/interview-log.md");
    const report = analyzeGenuineInterviewLog(readFileSync(logPath, "utf8"), logPath);
    assert.equal(report.genuine_count, 0);
    assert.equal(report.status, "NO_GENUINE_INTERVIEWS_YET");
    assert.equal(report.avg_incident_cost_lkr, null);
    assert.equal(report.avg_wtp_monthly_lkr, null);
  });

  it("refuses to ingest sample/simulated interview files", () => {
    const samplePath = path.join(ROOT, "docs/evidence/interview-log.sample.md");
    assert.throws(
      () => analyzeGenuineInterviewLog(readFileSync(samplePath, "utf8"), samplePath),
      /Refused to analyze sample\/simulated/i,
    );
  });

  it("accurately computes averages when genuine anonymised entries are provided", () => {
    const mockGenuine = `
# Official Log
## Interview I1-01
**Role & Business Type:** Owner, 10-room guesthouse
**Q7.** Cost LKR 12,000
**Q8.** Would pay LKR 2,500 per month

## Interview I2-01
**Role & Business Type:** Accountant, boutique hotel
**Q7.** Cost LKR 8,000
**Q8.** Not given
`;
    const report = analyzeGenuineInterviewLog(mockGenuine, "docs/evidence/interview-log.md");
    assert.equal(report.genuine_count, 2);
    assert.equal(report.status, "GENUINE_DATA_ANALYZED");
    assert.equal(report.avg_incident_cost_lkr, 10000);
    assert.equal(report.avg_wtp_monthly_lkr, 2500);
  });
});
