// T1.6 schema tests: request and response shapes of the procurement routes (decisions D1, D30).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { budgetSummarySchema, createProcurementRequestSchema, createQuoteRequestSchema, procurementDetailResponseSchema } from "./procurement-api.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const procurement = { items: "guest kits", quantity: 100, deadline: "2026-12-05", budget_lkr: "120000.00" };

describe("createProcurementRequestSchema", () => {
  test("accepts the Screen 1 form fields and trims the items", () => {
    assert.equal(createProcurementRequestSchema.parse({ ...procurement, items: "  guest kits  " }).items, "guest kits");
  });
  test("rejects unknown keys (owner_id, description, status), bad dates, bad quantities and bad amounts", () => {
    for (const extra of [{ owner_id: ID }, { description: "x" }, { status: "x" }]) assert.equal(createProcurementRequestSchema.safeParse({ ...procurement, ...extra }).success, false);
    for (const bad of [{ deadline: "2026-02-30" }, { deadline: "2026-1-5" }, { quantity: 0 }, { quantity: 2.5 }, { budget_lkr: "0.00" }, { budget_lkr: "1.234" }, { items: "a\nb" }, { items: "" }]) {
      assert.equal(createProcurementRequestSchema.safeParse({ ...procurement, ...bad }).success, false, JSON.stringify(bad));
    }
  });
});

describe("createQuoteRequestSchema", () => {
  const quote = { procurement_id: ID, supplier_id: ID, amount_lkr: "70000.00", quote_data: { note: "x" } };
  test("accepts a JSON object up to 8 KB", () => assert.equal(createQuoteRequestSchema.safeParse(quote).success, true));
  test("rejects unknown keys, non-objects and oversized data", () => {
    assert.equal(createQuoteRequestSchema.safeParse({ ...quote, owner_id: ID }).success, false);
    assert.equal(createQuoteRequestSchema.safeParse({ ...quote, quote_data: [1] }).success, false);
    assert.equal(createQuoteRequestSchema.safeParse({ ...quote, quote_data: { big: "x".repeat(9000) } }).success, false);
  });
});

describe("procurementDetailResponseSchema", () => {
  test("DV5: additive summary fields default for old responses and reject private action fields", () => {
    const realBudget = {
      procurement_id: ID,
      total_budget_lkr: "10.00",
      reserved_lkr: "0.00",
      committed_lkr: "0.00",
      remaining_lkr: "10.00",
      reservations: [],
    };
    const old = { procurement: { id: ID, owner_id: ID, description: 'Stored request', budget: '10.00', status: 'open' }, quotes: [], permissions: [], decision_log: [], budget: realBudget };
    const parsed = procurementDetailResponseSchema.parse(old);
    assert.deepEqual(parsed.actions, []);
    assert.deepEqual(parsed.settlements, []);
    assert.equal(parsed.receipt_id, null);
    const action = { id: ID, action_type: 'ESCROW_LOCK', status: 'UNKNOWN', external_ref: null };
    assert.equal(procurementDetailResponseSchema.parse({ ...old, actions: [action], receipt_id: ID }).actions.length, 1);
    assert.equal(procurementDetailResponseSchema.safeParse({ ...old, actions: [{ ...action, commitment_salt: 'private' }] }).success, false);
    assert.equal(procurementDetailResponseSchema.safeParse({ ...old, receipt_id: 'bad' }).success, false);
  });
  test("the budget must be a real BudgetSummary (stub shapes are rejected)", () => {
    const valid = {
      procurement_id: ID,
      total_budget_lkr: "120000.00",
      reserved_lkr: "70000.00",
      committed_lkr: "0.00",
      remaining_lkr: "50000.00",
      reservations: [],
    };
    assert.equal(budgetSummarySchema.safeParse(valid).success, true);
    assert.equal(budgetSummarySchema.safeParse({ stub: true, message: "not connected" }).success, false);
    assert.equal(
      procurementDetailResponseSchema.safeParse({
        procurement: { id: ID, owner_id: ID, description: "Stored request", budget: "10.00", status: "open" },
        quotes: [],
        permissions: [],
        decision_log: [],
        budget: { stub: true, message: "not connected" },
      }).success,
      false,
    );
  });
});
