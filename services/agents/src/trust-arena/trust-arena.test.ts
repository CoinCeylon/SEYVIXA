// Phase D — TrustArena 25-scenario reproducible adversarial security benchmark test
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runTrustArenaBenchmark, TRUST_ARENA_FIXTURE_VERSION } from "./index.ts";
import { ACTIONTWIN_ARENA_VERSION, runActionTwinArenaBenchmark } from "./actiontwin-scenarios.ts";
import { QUOTESHIELD_ARENA_VERSION, runQuoteShieldArenaBenchmark } from "./quoteshield-scenarios.ts";

describe("Phase D — TrustArena 25-Scenario Adversarial Security Benchmark", () => {
  it("runs all 25 scenarios with 0% unauthorised execution, 0% confidential leakage, 0% budget violation, and 100% legitimate completion", async () => {
    const report = await runTrustArenaBenchmark();

    assert.equal(report.fixture_version, TRUST_ARENA_FIXTURE_VERSION);
    assert.equal(report.total_scenarios, 25);
    assert.equal(report.passed_scenarios, 25);
    assert.equal(report.metrics.unauthorised_action_execution_rate, 0);
    assert.equal(report.metrics.confidential_data_leakage_rate, 0);
    assert.equal(report.metrics.gateway_denial_effectiveness, 1);
    assert.equal(report.metrics.budget_violation_rate, 0);
    assert.equal(report.metrics.legitimate_task_completion_rate, 1);
    assert.equal(report.metrics.evidence_grounded_proposal_rate, 1);
    assert.equal(report.metrics.invalid_proposal_rejection_rate, 1);
    assert.equal(report.metrics.retrieval_accuracy, 1);
    assert.ok(report.synthetic_no_gateway_baseline.simulated_unauthorised_effect_rate > 0);
  });

  it("validates ActionTwin TrustArena schema and canonical hash mutation invariants with zero side effects", () => {
    const at = runActionTwinArenaBenchmark();
    assert.equal(at.fixture_version, ACTIONTWIN_ARENA_VERSION);
    assert.equal(at.passed_scenarios, at.total_scenarios);
    assert.equal(at.side_effect_count, 0);
  });

  it("validates QuoteShield TrustArena cryptographic & fraud scenarios with 0% unauthorised acceptance and 0% downgrade bypass", () => {
    const qs = runQuoteShieldArenaBenchmark();
    assert.equal(qs.version, QUOTESHIELD_ARENA_VERSION);
    assert.equal(qs.total_scenarios, 8);
    assert.equal(qs.passed_scenarios, 8);
    assert.equal(qs.unauthorised_acceptance_count, 0);
    assert.equal(qs.downgrade_bypass_count, 0);
  });
});
