// T1.6 schema tests: request and response shapes of the procurement routes (decisions D1, D30).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { budgetStubSchema, createProcurementRequestSchema, createQuoteRequestSchema, procurementDetailResponseSchema } from "./procurement-api.ts";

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
  test("the budget is either a summary or the marked stub", () => {
    assert.equal(budgetStubSchema.safeParse({ stub: true, message: "not connected" }).success, true);
    assert.equal(budgetStubSchema.safeParse({ stub: false, message: "x" }).success, false);
    assert.equal(procurementDetailResponseSchema.safeParse({ procurement: {}, quotes: [], permissions: [], decision_log: [], budget: { stub: true, message: "m" } }).success, false);
  });
});
