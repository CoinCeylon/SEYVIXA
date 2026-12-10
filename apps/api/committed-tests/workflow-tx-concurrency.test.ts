// HTTP-Level Production Transaction-Boundary Concurrency & Rollback Tests (Real pg.Pool + poolTransaction)
// Exercises the exact production wiring (`poolTransaction(pool)` -> `buildApp` -> `POST /api/procurements/:id/workflow`)
// across multiple independent PostgreSQL connections (NO outer rollback wrapper, NO fake pass-through tx):
//   - WF-TX-1: Concurrent HTTP `approve` vs `cancel` racing on AWAITING_OWNER_APPROVAL -> exact 1 wins, 1 returns 409, zero partial state
//   - WF-TX-2: Concurrent duplicate HTTP `start` & `approve` -> idempotent, zero duplicate workflows/ledgers/escrows
//   - WF-TX-3: Failure mid-`approve` (`RECEIPT_GENERATE` throws after `OWNER_REVIEW` + `ESCROW_LOCK` action insert) -> full PostgreSQL ROLLBACK
//   - WF-TX-4: Concurrent HTTP budget reservations exceeding procurement budget -> exact 1 succeeds, 1 BUDGET_EXCEEDED

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { createBudgetGuard, createGetBudget } from "@seyvixa/budget";
import { buildApp } from "../src/app.ts";
import { createAgent } from "../src/agent-auth.ts";
import { createGrant } from "../src/grants.ts";
import { poolTransaction } from "../src/pool-transaction.ts";
import { reviewSupplierVerification, submitSupplierVerification } from "../src/supplier-verification-service.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const INTEGRITY_KEY = "wf-tx-boundary-integrity-key-32ch";
const T0 = new Date("2026-12-10T03:30:00.000Z");
const ESCROW = {
  scriptAddress:
    "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg",
  amountTada: "5.000000",
};

describe("HTTP Workflow — Production Transaction-Boundary Concurrency & Rollback (Real pg.Pool)", () => {
  let pool: InstanceType<typeof pg.Pool>;
  const createdProcIds: string[] = [];

  const insertId = async (sql: string, params: unknown[] = []): Promise<string> => {
    const res = await pool.query(sql, params);
    return String(res.rows[0]!.id);
  };

  before(async () => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
  });

  after(async () => {
    // Clean up actions & policy_events created by our committed HTTP tests so p0-p1.test.ts sees 0 pre-existing actions
    for (const pid of createdProcIds) {
      await pool.query("UPDATE escrow_lifecycle_records SET action_id = NULL WHERE procurement_id = $1", [pid]);
      await pool.query("UPDATE agent_execution_sessions SET action_id = NULL WHERE procurement_id = $1", [pid]);
      await pool.query("UPDATE procurement_workflows SET escrow_action_id = NULL WHERE procurement_id = $1", [pid]);
      await pool.query("DELETE FROM policy_events WHERE procurement_id = $1", [pid]);
      await pool.query("DELETE FROM actions WHERE procurement_id = $1", [pid]);
    }
    await pool.end();
  });

  const setupAppAndProcurement = async (
    label: string,
    extra: { workflowBeforeStep?: (step: any) => Promise<void> } = {},
  ) => {
    const ownerId = await insertId(
      "INSERT INTO users (name, role, owner_address, payment_pubkey, payment_key_hash) VALUES ($1, 'owner', $2, $3, $4) RETURNING id",
      [
        `Tx Owner ${label}`,
        "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae",
        "bb".repeat(32),
        "aa".repeat(28),
      ],
    );
    const { id: agentId, token: agentToken } = await createAgent(pool, { name: `Tx Agent ${label}` });
    await createGrant(
      pool,
      {
        ownerId,
        agentId,
        scopes: ["supplier:search", "quote:read", "proposal:prepare", "budget:reserve", "resource:quotes/*", "resource:budget/*"],
        spendLimit: "120000.00",
        expiresAt: new Date("2026-12-31T23:59:59.000Z"),
        issuer: "wf-tx-test",
      },
      INTEGRITY_KEY,
    );
    const supplierId = await insertId(
      "INSERT INTO suppliers (name, payee_address) VALUES ($1, 'addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz') RETURNING id",
      [`Tx Supplier ${label}`],
    );
    await submitSupplierVerification(pool, { ownerId, supplierId, businessRegNumber: "PV-555555", now: T0 });
    await reviewSupplierVerification(pool, {
      ownerId,
      supplierId,
      decision: "VERIFIED",
      reviewerNotes: "Verified for tx-boundary test",
      now: T0,
    });

    const tx = poolTransaction(pool);
    const app = buildApp({
      db: pool,
      transaction: tx,
      budget: createBudgetGuard(tx),
      getBudget: createGetBudget(pool),
      integrityKey: INTEGRITY_KEY,
      ownerLogin: { login: `owner-${label}`, password: "tx-password-123" },
      ownerId,
      escrow: ESCROW,
      now: () => T0,
      logger: false,
      workflowBeforeStep: extra.workflowBeforeStep,
    });
    await app.ready();

    const loginRes = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { login: `owner-${label}`, password: "tx-password-123" },
    });
    assert.equal(loginRes.statusCode, 200);
    const cookie = (loginRes.headers["set-cookie"] as string).split(";")[0]!;

    const procRes = await app.inject({
      method: "POST",
      url: "/api/procurements",
      headers: { cookie },
      payload: { items: `eco kits ${label}`, quantity: 50, deadline: "2026-12-28", budget_lkr: "120000.00" },
    });
    assert.equal(procRes.statusCode, 201);
    const procId = String(procRes.json().id);
    createdProcIds.push(procId);

    await pool.query(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 65000.00, $3)",
      [procId, supplierId, JSON.stringify({ supplier_name: `Tx Supplier ${label}`, item: `eco kits ${label}`, quantity: 50 })],
    );

    return { app, ownerId, agentId, agentToken, supplierId, procId, cookie };
  };

  test("WF-TX-1: concurrent HTTP approve vs cancel on real pg.Pool -> strictly 1 wins, 1 returns 409, DB state 100% consistent", async () => {
    const { app, procId, cookie } = await setupAppAndProcurement("race-ac");
    try {
      const startRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `tx1-start-${procId}` },
      });
      assert.equal(startRes.statusCode, 200);
      const wf = startRes.json().workflow;
      assert.equal(wf.status, "AWAITING_OWNER_APPROVAL");

      const [approveRes, cancelRes] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/procurements/${procId}/workflow`,
          headers: { cookie },
          payload: { action: "approve", approval_binding: wf.approval_binding },
        }),
        app.inject({
          method: "POST",
          url: `/api/procurements/${procId}/workflow`,
          headers: { cookie },
          payload: { action: "cancel", reason: "Concurrent cancel race" },
        }),
      ]);

      const codes = [approveRes.statusCode, cancelRes.statusCode].sort();
      assert.deepEqual(codes, [200, 409]);

      const dbWf = (await pool.query("SELECT status FROM procurement_workflows WHERE procurement_id = $1", [procId])).rows[0]!;
      const dbSess = (await pool.query("SELECT status FROM agent_execution_sessions WHERE procurement_id = $1", [procId])).rows[0]!;
      const dbEscrows = (await pool.query("SELECT status FROM escrow_lifecycle_records WHERE procurement_id = $1", [procId])).rows;
      const dbLedgerStages = (
        await pool.query(
          "SELECT lifecycle_stage FROM budget_ledger_entries WHERE procurement_id = $1 ORDER BY created_at ASC, CASE lifecycle_stage WHEN 'RESERVED' THEN 1 WHEN 'APPROVED' THEN 2 WHEN 'COMMITTED' THEN 3 WHEN 'RELEASED' THEN 4 ELSE 5 END ASC",
          [procId],
        )
      ).rows.map((r) => r.lifecycle_stage);

      if (dbWf.status === "SETTLEMENT_PREPARED") {
        assert.equal(dbSess.status, "COMPLETED");
        assert.equal(dbEscrows.length, 1);
        assert.equal(dbEscrows[0]!.status, "CREATED");
        assert.deepEqual(dbLedgerStages, ["RESERVED", "APPROVED", "COMMITTED"]);
      } else {
        assert.equal(dbWf.status, "CANCELLED");
        assert.equal(dbSess.status, "CANCELLED");
        assert.equal(dbEscrows.length, 0);
        assert.deepEqual(dbLedgerStages, ["RESERVED", "RELEASED"]);
      }
    } finally {
      await app.close();
    }
  });

  test("WF-TX-2: concurrent duplicate HTTP start & approve requests are idempotent with zero duplicate records", async () => {
    const { app, procId, cookie } = await setupAppAndProcurement("dup-http");
    try {
      const [s1, s2] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/procurements/${procId}/workflow`,
          headers: { cookie },
          payload: { action: "start", idempotency_key: `tx2-start-${procId}` },
        }),
        app.inject({
          method: "POST",
          url: `/api/procurements/${procId}/workflow`,
          headers: { cookie },
          payload: { action: "start", idempotency_key: `tx2-start-${procId}` },
        }),
      ]);
      assert.equal(s1.statusCode, 200);
      assert.equal(s2.statusCode, 200);

      // Ensure workflow has reached AWAITING_OWNER_APPROVAL before concurrent approves
      const wfState = await app.inject({ method: "GET", url: `/api/procurements/${procId}`, headers: { cookie } });
      const wf = wfState.json().workflow;
      assert.equal(wf.status, "AWAITING_OWNER_APPROVAL");

      const [a1, a2] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/procurements/${procId}/workflow`,
          headers: { cookie },
          payload: { action: "approve", approval_binding: wf.approval_binding },
        }),
        app.inject({
          method: "POST",
          url: `/api/procurements/${procId}/workflow`,
          headers: { cookie },
          payload: { action: "approve", approval_binding: wf.approval_binding },
        }),
      ]);
      assert.equal(a1.statusCode, 200);
      assert.equal(a2.statusCode, 200);

      const wfCount = (await pool.query("SELECT count(*)::int AS c FROM procurement_workflows WHERE procurement_id = $1", [procId])).rows[0]!.c;
      const escCount = (await pool.query("SELECT count(*)::int AS c FROM escrow_lifecycle_records WHERE procurement_id = $1", [procId])).rows[0]!.c;
      const ledgerStages = (
        await pool.query(
          "SELECT lifecycle_stage FROM budget_ledger_entries WHERE procurement_id = $1 ORDER BY created_at ASC, CASE lifecycle_stage WHEN 'RESERVED' THEN 1 WHEN 'APPROVED' THEN 2 WHEN 'COMMITTED' THEN 3 ELSE 4 END ASC",
          [procId],
        )
      ).rows.map((r) => r.lifecycle_stage);

      assert.equal(wfCount, 1);
      assert.equal(escCount, 1);
      assert.deepEqual(ledgerStages, ["RESERVED", "APPROVED", "COMMITTED"]);
    } finally {
      await app.close();
    }
  });

  test("WF-TX-3: mid-approve failure rolls back entire PostgreSQL transaction with zero partial actions, escrows, or ledger transitions", async () => {
    let shouldFail = false;
    const { app, procId, cookie } = await setupAppAndProcurement("rollback", {
      workflowBeforeStep: async (step) => {
        if (shouldFail && step === "RECEIPT_GENERATE") {
          throw new Error("INJECTED_MID_APPROVE_DB_FAILURE");
        }
      },
    });
    try {
      const startRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `tx3-start-${procId}` },
      });
      assert.equal(startRes.statusCode, 200);
      const wf = startRes.json().workflow;
      assert.equal(wf.status, "AWAITING_OWNER_APPROVAL");

      // Inject failure AFTER OWNER_REVIEW event + ESCROW_LOCK action insert inside approve transaction
      shouldFail = true;
      const failedApprove = await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "approve", approval_binding: wf.approval_binding },
      });
      assert.equal(failedApprove.statusCode, 500);

      // Verify FULL ROLLBACK: workflow is still AWAITING_OWNER_APPROVAL, 0 ESCROW_LOCK actions, 0 escrows, ledger still [RESERVED]
      const wfRow = (await pool.query("SELECT status FROM procurement_workflows WHERE procurement_id = $1", [procId])).rows[0]!;
      const actionCount = (await pool.query("SELECT count(*)::int AS c FROM actions WHERE procurement_id = $1 AND action_type = 'ESCROW_LOCK'", [procId])).rows[0]!.c;
      const escCount = (await pool.query("SELECT count(*)::int AS c FROM escrow_lifecycle_records WHERE procurement_id = $1", [procId])).rows[0]!.c;
      const ledgerStages = (await pool.query("SELECT lifecycle_stage FROM budget_ledger_entries WHERE procurement_id = $1", [procId])).rows.map((r) => r.lifecycle_stage);

      assert.equal(wfRow.status, "AWAITING_OWNER_APPROVAL");
      assert.equal(actionCount, 0);
      assert.equal(escCount, 0);
      assert.deepEqual(ledgerStages, ["RESERVED"]);
    } finally {
      await app.close();
    }
  });

  test("WF-TX-4: two concurrent HTTP budget reservations exceeding procurement budget -> strictly 1 succeeds, 1 BUDGET_EXCEEDED", async () => {
    const { app, procId, agentToken } = await setupAppAndProcurement("conc-budget");
    try {
      const [r1, r2] = await Promise.all([
        app.inject({
          method: "POST",
          url: "/api/budget/reservations",
          headers: { authorization: `Bearer ${agentToken}` },
          payload: {
            procurement_id: procId,
            amount_lkr: "70000.00",
            idempotency_key: `tx4-res-a-${procId}`,
          },
        }),
        app.inject({
          method: "POST",
          url: "/api/budget/reservations",
          headers: { authorization: `Bearer ${agentToken}` },
          payload: {
            procurement_id: procId,
            amount_lkr: "65000.00",
            idempotency_key: `tx4-res-b-${procId}`,
          },
        }),
      ]);

      const bodies = [r1, r2].map((r) => {
        assert.equal(r.statusCode, 200);
        return r.json();
      });
      const allowed = bodies.filter((b) => b.status === "RESERVED" && typeof b.reservation_id === "string");
      const denied = bodies.filter((b) => b.decision === "DENY");
      assert.equal(allowed.length, 1);
      assert.equal(denied.length, 1);
      assert.equal(denied[0]!.reason_code, "BUDGET_EXCEEDED");
    } finally {
      await app.close();
    }
  });
});
