// Workstream 5 — Tests for genuine-only interview analyzer
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, test } from "node:test";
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

  it("never counts a sample-bannered entry placed inside docs/evidence/interview-log.md as genuine", () => {
    // Pad header past 15 lines (matching the real official docs/evidence/interview-log.md preamble)
    // so we specifically exercise per-entry filtering inside the genuine region.
    const preamble = [
      "# Official SME Discovery Interview Log",
      "",
      "Record only genuine anonymised interviews below.",
      ...Array.from({ length: 14 }, (_, i) => `Rule ${i + 1}: keep participant identities anonymous.`),
      "",
    ].join("\n");

    const logWithSampleEntries = `${preamble}
## Interview SAMPLE-01
> **SIMULATED DATA — NOT A REAL INTERVIEW.**
**Role & Business Type:** Owner, 10-room guesthouse
**Q7.** Cost LKR 18,000
**Q8.** Would pay LKR 3,000 per month

## Interview SAMPLE-02
> **SAMPLE / SIMULATED — NOT REAL INTERVIEW EVIDENCE.**
**Role & Business Type:** Manager, boutique hotel
**Q7.** Cost LKR 25,000
**Q8.** Would pay LKR 5,000 per month

## Simulated sample data (do not count)

## Interview SAMPLE-03
**Role & Business Type:** Accountant, restaurant
**Q7.** Cost LKR 9,000
**Q8.** Would pay LKR 2,000 per month
`;
    const report = analyzeGenuineInterviewLog(logWithSampleEntries, "docs/evidence/interview-log.md");
    assert.equal(report.genuine_count, 0);
    assert.equal(report.status, "NO_GENUINE_INTERVIEWS_YET");
    assert.equal(report.avg_incident_cost_lkr, null);
    assert.equal(report.avg_wtp_monthly_lkr, null);
  });
});

test("a filled table row without a detailed interview section yields LOG_INCONSISTENT and no statistics", () => {
  const md = "# Log\n| # | Role |\n|---|---|\n| 1 | Owner, small hotel | WhatsApp |\n";
  const r = analyzeGenuineInterviewLog(md, "interview-log.md");
  assert.equal(r.status, "LOG_INCONSISTENT");
  assert.equal(r.avg_wtp_monthly_lkr, null);
});
