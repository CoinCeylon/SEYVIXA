// PR #203 Security Remediation — Internal Budget Ledger Security & Concurrency Suite (PostgreSQL)
// Covers VULN-1 (cross-owner idempotency isolation) and VULN-2 (Scenarios A, B, C, D:
// same-procurement multi-reservation accounting, overspend block, selective release, and multi-connection concurrency).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { createInternalBudgetLedger, type TxClient } from "./index.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";

describe("Internal Budget Ledger — Security & Concurrency Remediation (VULN-1 & VULN-2)", () => {
  let pool: InstanceType<typeof pg.Pool>;
  let ledgerSvc: ReturnType<typeof createInternalBudgetLedger>;

  const tx = async <T>(fn: (db: TxClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const out = await fn(client as unknown as TxClient);
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  };

  const insertId = async (sql: string, params: unknown[] = []): Promise<string> => {
    const res = await pool.query(sql, params);
    return String(res.rows[0]!.id);
  };

  before(async () => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
    ledgerSvc = createInternalBudgetLedger(tx);
  });

  after(async () => {
    await pool.end();
  });

  test("VULN-1: blocks cross-owner idempotency replay and parameter tampering while keeping legitimate retries idempotent", async () => {
    const ownerA = await insertId("INSERT INTO users (name, role) VALUES ('Ledger Sec Owner A', 'owner') RETURNING id");
    const ownerB = await insertId("INSERT INTO users (name, role) VALUES ('Ledger Sec Owner B', 'owner') RETURNING id");
    const procA1 = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Proc A1', 100000.00, 'open') RETURNING id",
      [ownerA],
    );
    const procA2 = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Proc A2', 100000.00, 'open') RETURNING id",
      [ownerA],
    );
    const procB = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Proc B', 50000.00, 'open') RETURNING id",
      [ownerB],
    );

    const ledgerA = await ledgerSvc.createLedger({
      ownerId: ownerA,
      department: "Finance",
      projectCode: `VULN1-A-${ownerA.slice(0, 6)}`,
      totalBudgetLkr: "100000.00",
      approvalThresholdLkr: "10000.00",
    });
    const ledgerB = await ledgerSvc.createLedger({
      ownerId: ownerB,
      department: "Finance",
      projectCode: `VULN1-B-${ownerB.slice(0, 6)}`,
      totalBudgetLkr: "50000.00",
      approvalThresholdLkr: "5000.00",
    });

    const rA = await ledgerSvc.reserve({
      ownerId: ownerA,
      ledgerId: ledgerA.id,
      procurementId: procA1,
      amountLkr: "40000.00",
      idempotencyKey: `v1-res-${ownerA}`,
      actor: `owner:${ownerA}`,
      reason: "Reserve A1",
    });
    assert.equal(rA.ok, true);
    if (!rA.ok) return;

    const tKey = `v1-trans-${ownerA}`;
    const tA = await ledgerSvc.transition({
      ownerId: ownerA,
      ledgerId: ledgerA.id,
      procurementId: procA1,
      reservationGroupId: rA.entry.reservationGroupId,
      targetStage: "APPROVED",
      idempotencyKey: tKey,
      actor: `owner:${ownerA}`,
      reason: "Owner A approved",
    });
    assert.equal(tA.ok, true);

    // Legitimate retry by Owner A succeeds idempotently
    const retryA = await ledgerSvc.transition({
      ownerId: ownerA,
      ledgerId: ledgerA.id,
      procurementId: procA1,
      reservationGroupId: rA.entry.reservationGroupId,
      targetStage: "APPROVED",
      idempotencyKey: tKey,
      actor: `owner:${ownerA}`,
      reason: "Owner A retry",
    });
    assert.equal(retryA.ok, true);
    if (retryA.ok) assert.equal(retryA.repeated, true);

    // Cross-owner replay by Owner B MUST throw and never disclose Owner A's entry
    await assert.rejects(
      () =>
        ledgerSvc.transition({
          ownerId: ownerB,
          ledgerId: ledgerB.id,
          procurementId: procB,
          targetStage: "APPROVED",
          idempotencyKey: tKey,
          actor: `owner:${ownerB}`,
          reason: "Cross-owner probe",
        }),
      /idempotencyKey already used/,
    );

    // Reusing key with a different procurement MUST throw
    await assert.rejects(
      () =>
        ledgerSvc.transition({
          ownerId: ownerA,
          ledgerId: ledgerA.id,
          procurementId: procA2,
          targetStage: "APPROVED",
          idempotencyKey: tKey,
          actor: `owner:${ownerA}`,
          reason: "Different procurement reuse",
        }),
      /idempotencyKey already used/,
    );

    // Reusing key with a different target stage MUST throw
    await assert.rejects(
      () =>
        ledgerSvc.transition({
          ownerId: ownerA,
          ledgerId: ledgerA.id,
          procurementId: procA1,
          targetStage: "COMMITTED",
          idempotencyKey: tKey,
          actor: `owner:${ownerA}`,
          reason: "Different stage reuse",
        }),
      /idempotencyKey already used/,
    );
  });

  test("VULN-2 Scenarios A, B, C: multi-reservation accounting on same procurement, overspend block & selective release", async () => {
    const owner = await insertId("INSERT INTO users (name, role) VALUES ('Ledger Sec Owner V2', 'owner') RETURNING id");
    const procA = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Multi-res Proc A', 100000.00, 'open') RETURNING id",
      [owner],
    );
    const ledger = await ledgerSvc.createLedger({
      ownerId: owner,
      department: "Procurement",
      projectCode: `VULN2-ABC-${owner.slice(0, 6)}`,
      totalBudgetLkr: "100000.00",
      approvalThresholdLkr: "10000.00",
    });

    // Scenario A: Reserve 70,000 then 25,000 for same procurement A -> 95,000 reserved, 5,000 available
    const res1 = await ledgerSvc.reserve({
      ownerId: owner,
      ledgerId: ledger.id,
      procurementId: procA,
      amountLkr: "70000.00",
      idempotencyKey: `v2-a1-${owner}`,
      actor: "agent:1",
      reason: "Lot 1",
    });
    assert.equal(res1.ok, true);
    if (!res1.ok) return;

    const res2 = await ledgerSvc.reserve({
      ownerId: owner,
      ledgerId: ledger.id,
      procurementId: procA,
      amountLkr: "25000.00",
      idempotencyKey: `v2-a2-${owner}`,
      actor: "agent:1",
      reason: "Lot 2",
    });
    assert.equal(res2.ok, true);
    if (!res2.ok) return;

    const balA = await ledgerSvc.getLedgerBalance(owner, ledger.id);
    assert.equal(balA?.reservedLkr, "95000.00");
    assert.equal(balA?.availableLkr, "5000.00");

    // Scenario B: Additional 10,000 reservation -> BUDGET_EXCEEDED
    const resOver = await ledgerSvc.reserve({
      ownerId: owner,
      ledgerId: ledger.id,
      procurementId: procA,
      amountLkr: "10000.00",
      idempotencyKey: `v2-b-${owner}`,
      actor: "agent:1",
      reason: "Exceeds 5,000 remaining",
    });
    assert.equal(resOver.ok, false);
    if (!resOver.ok) assert.equal(resOver.code, "BUDGET_EXCEEDED");

    // Scenario C: Release ONLY the 25,000 reservation -> 70,000 still reserved, 30,000 available
    const rel2 = await ledgerSvc.transition({
      ownerId: owner,
      ledgerId: ledger.id,
      procurementId: procA,
      reservationGroupId: res2.entry.reservationGroupId,
      targetStage: "RELEASED",
      idempotencyKey: `v2-c-rel2-${owner}`,
      actor: `owner:${owner}`,
      reason: "Cancel Lot 2 only",
    });
    assert.equal(rel2.ok, true);

    const balC = await ledgerSvc.getLedgerBalance(owner, ledger.id);
    assert.equal(balC?.reservedLkr, "70000.00");
    assert.equal(balC?.availableLkr, "30000.00");
  });

  test("VULN-2 Scenario D: 10 concurrent PostgreSQL connections racing against the SAME procurement enforce exact budget ceiling", async () => {
    const owner = await insertId("INSERT INTO users (name, role) VALUES ('Ledger Conc Owner', 'owner') RETURNING id");
    const procSame = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Concurrent Same Proc', 100000.00, 'open') RETURNING id",
      [owner],
    );
    const ledger = await ledgerSvc.createLedger({
      ownerId: owner,
      department: "Procurement",
      projectCode: `VULN2-CONC-${owner.slice(0, 6)}`,
      totalBudgetLkr: "100000.00",
      approvalThresholdLkr: "5000.00",
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        ledgerSvc.reserve({
          ownerId: owner,
          ledgerId: ledger.id,
          procurementId: procSame,
          amountLkr: "20000.00",
          idempotencyKey: `v2-conc-${owner}-${idx}`,
          actor: `agent:worker-${idx}`,
          reason: `Concurrent slice ${idx}`,
        }),
      ),
    );

    const okCount = results.filter((r) => r.ok).length;
    const exceededCount = results.filter((r) => !r.ok && r.code === "BUDGET_EXCEEDED").length;
    assert.equal(okCount, 5);
    assert.equal(exceededCount, 5);

    const finalBal = await ledgerSvc.getLedgerBalance(owner, ledger.id);
    assert.equal(finalBal?.reservedLkr, "100000.00");
    assert.equal(finalBal?.availableLkr, "0.00");
  });
});
