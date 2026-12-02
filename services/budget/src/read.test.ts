// services/budget/src/read.test.ts — Unit tests for read-only getBudget helper (T4.3)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budgetSummarySchema } from "@seyvixa/shared";
import { getBudget, createGetBudget, BudgetGuardError } from "./index.ts";
import type { TxClient } from "./guard.ts";

describe("T4.3 — Read-Only getBudget Helper", () => {
  const validProcurementId = "40000000-0000-4000-8000-000000000001";
  const agentId = "20000000-0000-4000-8000-000000000002";

  it("returns schema-compliant BudgetSummary with accurate reserved, committed, and remaining amounts", async () => {
    const executedQueries: string[] = [];

    const mockDb: TxClient = {
      async query(text: string, values?: unknown[]) {
        executedQueries.push(text);
        if (text.includes("FROM procurements")) {
          return {
            rows: [{ total_budget_lkr: "120000.00" }],
          };
        }
        if (text.includes("FROM budget_reservations")) {
          return {
            rows: [
              {
                id: "31000000-0000-4000-8000-000000000001",
                procurement_id: validProcurementId,
                agent_id: agentId,
                amount: "50000.00",
                status: "RESERVED",
                idempotency_key: "idem-1",
              },
              {
                id: "31000000-0000-4000-8000-000000000002",
                procurement_id: validProcurementId,
                agent_id: agentId,
                amount: "20000.00",
                status: "COMMITTED",
                idempotency_key: "idem-2",
              },
              {
                id: "31000000-0000-4000-8000-000000000003",
                procurement_id: validProcurementId,
                agent_id: agentId,
                amount: "15000.00",
                status: "RELEASED",
                idempotency_key: "idem-3",
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    const summary = await getBudget(mockDb, validProcurementId);

    // Validate with shared Zod schema
    const validated = budgetSummarySchema.parse(summary);
    assert.equal(validated.procurement_id, validProcurementId);
    assert.equal(validated.total_budget_lkr, "120000.00");
    assert.equal(validated.reserved_lkr, "50000.00");
    assert.equal(validated.committed_lkr, "20000.00");
    // Remaining = 120,000 - (50,000 reserved + 20,000 committed) = 50,000.00
    // Released 15,000 does NOT reduce remaining budget
    assert.equal(validated.remaining_lkr, "50000.00");
    assert.equal(validated.reservations.length, 3);

    // Verify it took NO locks and performed NO write queries
    for (const q of executedQueries) {
      assert.equal(/FOR UPDATE/i.test(q), false, "Must never use FOR UPDATE");
      assert.equal(/INSERT/i.test(q), false, "Must never write INSERT");
      assert.equal(/UPDATE/i.test(q), false, "Must never write UPDATE");
      assert.equal(/DELETE/i.test(q), false, "Must never write DELETE");
    }
  });

  it("handles zero reservations cleanly and sets remaining equal to total", async () => {
    const mockDb: TxClient = {
      async query(text: string) {
        if (text.includes("FROM procurements")) {
          return { rows: [{ total_budget_lkr: "85000.00" }] };
        }
        return { rows: [] };
      },
    };

    const summary = await getBudget(mockDb, validProcurementId);
    assert.equal(summary.total_budget_lkr, "85000.00");
    assert.equal(summary.reserved_lkr, "0.00");
    assert.equal(summary.committed_lkr, "0.00");
    assert.equal(summary.remaining_lkr, "85000.00");
    assert.deepEqual(summary.reservations, []);
  });

  it("floors remaining amount to 0.00 if held amounts equal or exceed total", async () => {
    const mockDb: TxClient = {
      async query(text: string) {
        if (text.includes("FROM procurements")) {
          return { rows: [{ total_budget_lkr: "50000.00" }] };
        }
        return {
          rows: [
            {
              id: "31000000-0000-4000-8000-000000000001",
              procurement_id: validProcurementId,
              agent_id: agentId,
              amount: "60000.00",
              status: "COMMITTED",
              idempotency_key: "idem-x",
            },
          ],
        };
      },
    };

    const summary = await getBudget(mockDb, validProcurementId);
    assert.equal(summary.total_budget_lkr, "50000.00");
    assert.equal(summary.committed_lkr, "60000.00");
    assert.equal(summary.remaining_lkr, "0.00");
  });

  it("throws BudgetGuardError if procurement is unknown", async () => {
    const mockDb: TxClient = {
      async query() {
        return { rows: [] };
      },
    };

    await assert.rejects(
      async () => getBudget(mockDb, validProcurementId),
      /unknown procurement/
    );
  });

  it("throws BudgetGuardError if procurementId is invalid", async () => {
    const mockDb: TxClient = {
      async query() {
        return { rows: [] };
      },
    };

    await assert.rejects(
      async () => getBudget(mockDb, "not-a-uuid"),
      /must be a valid id/
    );
  });

  it("createGetBudget curried helper calls getBudget with bound database", async () => {
    const mockDb: TxClient = {
      async query(text: string) {
        if (text.includes("FROM procurements")) {
          return { rows: [{ total_budget_lkr: "100000.00" }] };
        }
        return { rows: [] };
      },
    };

    const getBudgetFn = createGetBudget(mockDb);
    const summary = await getBudgetFn(validProcurementId);
    assert.equal(summary.total_budget_lkr, "100000.00");
  });
});
