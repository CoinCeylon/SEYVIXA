// T4.1c schema tests: the Procurement Agent output (decision D56 draft).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { noProposalSchema, procurementAgentOutputSchema, procurementProposalSchema } from "./proposal.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const proposal = { supplier_id: ID, quote_id: ID, total_lkr: "70000.00", delivery_days: 5, eligibility_status: "unknown", rationale: "Lowest eligible price." };

describe("procurementProposalSchema", () => {
  test("accepts a complete proposal", () => assert.equal(procurementProposalSchema.safeParse(proposal).success, true));
  test("rejects unknown keys the model must never supply", () => {
    for (const extra of [{ procurement_id: ID }, { agent_id: ID }, { owner_id: ID }, { action_hash: "x" }, { ticket: "x" }]) {
      assert.equal(procurementProposalSchema.safeParse({ ...proposal, ...extra }).success, false, JSON.stringify(extra));
    }
  });
  test("rejects bad amounts, delivery days and long or empty text", () => {
    for (const bad of [{ total_lkr: "70000" }, { total_lkr: "0.00" }, { total_lkr: "70000.001" }, { delivery_days: 0 }, { delivery_days: 2.5 }, { rationale: "" }, { rationale: "x".repeat(501) }, { eligibility_status: "" }]) {
      assert.equal(procurementProposalSchema.safeParse({ ...proposal, ...bad }).success, false, JSON.stringify(bad));
    }
  });
  test("rejects a missing field", () => {
    const { quote_id: _omit, ...rest } = proposal;
    assert.equal(procurementProposalSchema.safeParse(rest).success, false);
  });
});

describe("noProposalSchema and the union", () => {
  test("accepts no_proposal with a rationale", () => assert.equal(noProposalSchema.safeParse({ no_proposal: true, rationale: "No eligible supplier." }).success, true));
  test("rejects no_proposal false and extra keys", () => {
    assert.equal(noProposalSchema.safeParse({ no_proposal: false, rationale: "x" }).success, false);
    assert.equal(noProposalSchema.safeParse({ no_proposal: true, rationale: "x", supplier_id: ID }).success, false);
  });
  test("the union accepts either shape and nothing else", () => {
    assert.equal(procurementAgentOutputSchema.safeParse(proposal).success, true);
    assert.equal(procurementAgentOutputSchema.safeParse({ no_proposal: true, rationale: "x" }).success, true);
    assert.equal(procurementAgentOutputSchema.safeParse({}).success, false);
  });
});

import { agentEligibilityFromVerification } from "./proposal.ts";

describe("agentEligibilityFromVerification", () => {
  test("maps only VERIFIED to eligible and fails closed to unknown", () => {
    assert.equal(agentEligibilityFromVerification("VERIFIED"), "eligible");
    assert.equal(agentEligibilityFromVerification("EXPIRED"), "expired");
    assert.equal(agentEligibilityFromVerification("REJECTED"), "rejected");
    for (const s of ["PENDING", "MANUAL_REVIEW", "UNVERIFIED", "verified", "", null, undefined, "SOMETHING_NEW"]) {
      assert.equal(agentEligibilityFromVerification(s as string | null | undefined), "unknown", String(s));
    }
  });
});
