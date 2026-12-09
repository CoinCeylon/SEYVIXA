// PR #209 — Durable Workflow Budget Reservation Recovery & Reconciliation Suite (BR-01..BR-09)
// Uses real PostgreSQL (`pg.Pool` + `poolTransaction(pool)`) and real Fastify (`buildApp`).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { createBudgetGuard, createGetBudget, type BudgetGuard } from "@seyvixa/budget";
import { buildApp } from "../src/app.ts";
import { createAgent } from "../src/agent-auth.ts";
import { createGrant } from "../src/grants.ts";
import { poolTransaction } from "../src/pool-transaction.ts";
import {
  enqueueBudgetReleaseOutbox,
  listOwnerBudgetReleaseOutbox,
  processBudgetReleaseOutbox,
  reconcileBudgetReservations,
} from "../src/budget-recovery.ts";
import { reviewSupplierVerification, submitSupplierVerification } from "../src/supplier-verification-service.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const INTEGRITY_KEY = "budget-recovery-integrity-key-32ch";
const T0 = new Date("2026-12-10T05:00:00.000Z");
const ESCROW = {
  scriptAddress:
    "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg",
  amountTada: "5.000000",
};

describe("PR #209 — Durable Budget Reservation Recovery & Reconciliation (BR-01..BR-09)", () => {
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
    for (const pid of createdProcIds) {
      await pool.query("UPDATE escrow_lifecycle_records SET action_id = NULL WHERE procurement_id = $1", [pid]);
      await pool.query("UPDATE agent_execution_sessions SET action_id = NULL WHERE procurement_id = $1", [pid]);
      await pool.query("UPDATE procurement_workflows SET escrow_action_id = NULL WHERE procurement_id = $1", [pid]);
      await pool.query("DELETE FROM policy_events WHERE procurement_id = $1", [pid]);
      await pool.query("DELETE FROM actions WHERE procurement_id = $1", [pid]);
    }
    await pool.end();
  });

  const setupScenario = async (
    label: string,
    opts: {
      skipImmediateOutboxDrain?: boolean;
      workflowBeforeStep?: (step: any) => Promise<void>;
      customBudget?: BudgetGuard;
    } = {},
  ) => {
    const ownerId = await insertId(
      "INSERT INTO users (name, role, owner_address, payment_pubkey, payment_key_hash) VALUES ($1, 'owner', $2, $3, $4) RETURNING id",
      [
        `BR Owner ${label}`,
        "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae",
        "bb".repeat(32),
        "aa".repeat(28),
      ],
    );
    const { id: agentId } = await createAgent(pool, { name: `BR Agent ${label}` });
    await createGrant(
      pool,
      {
        ownerId,
        agentId,
        scopes: ["supplier:search", "quote:read", "proposal:prepare", "budget:reserve", "resource:quotes/*", "resource:budget/*"],
        spendLimit: "120000.00",
        expiresAt: new Date("2026-12-31T23:59:59.000Z"),
        issuer: "br-test",
      },
      INTEGRITY_KEY,
    );
    const supplierId = await insertId(
      "INSERT INTO suppliers (name, payee_address) VALUES ($1, 'addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz') RETURNING id",
      [`BR Supplier ${label}`],
    );
    await submitSupplierVerification(pool, { ownerId, supplierId, businessRegNumber: "PV-321321", now: T0 });
    await reviewSupplierVerification(pool, {
      ownerId,
      supplierId,
      decision: "VERIFIED",
      reviewerNotes: "Verified for BR test",
      now: T0,
    });

    const tx = poolTransaction(pool);
    const realBudget = createBudgetGuard(tx);
    const app = buildApp({
      db: pool,
      transaction: tx,
      budget: opts.customBudget ?? realBudget,
      getBudget: createGetBudget(pool),
      integrityKey: INTEGRITY_KEY,
      ownerLogin: { login: `br-${label}`, password: "br-password-123" },
      ownerId,
      escrow: ESCROW,
      now: () => T0,
      logger: false,
      workflowBeforeStep: opts.workflowBeforeStep,
      workflowSkipImmediateOutboxDrain: opts.skipImmediateOutboxDrain,
    });
    await app.ready();

    const loginRes = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { login: `br-${label}`, password: "br-password-123" },
    });
    const cookie = (loginRes.headers["set-cookie"] as string).split(";")[0]!;

    const procRes = await app.inject({
      method: "POST",
      url: "/api/procurements",
      headers: { cookie },
      payload: { items: `recovery kits ${label}`, quantity: 50, deadline: "2026-12-28", budget_lkr: "120000.00" },
    });
    const procId = String(procRes.json().id);
    createdProcIds.push(procId);

    await pool.query(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 65000.00, $3)",
      [procId, supplierId, JSON.stringify({ supplier_name: `BR Supplier ${label}`, item: `recovery kits ${label}`, quantity: 50 })],
    );

    return { app, tx, realBudget, ownerId, agentId, supplierId, procId, cookie };
  };

  test("BR-01: workflow failure after BudgetGuard.reserve() durably compensates and releases reservation (no leak)", async () => {
    const { app, ownerId, procId, cookie } = await setupScenario("br01", {
      workflowBeforeStep: async (step) => {
        if (step === "ACTION_TWIN_SIMULATE") throw new Error("SIMULATED_POST_RESERVE_FAILURE");
      },
    });
    try {
      const startRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `br01-${procId}` },
      });
      assert.equal(startRes.statusCode, 200);
      assert.equal(startRes.json().workflow.status, "FAILED");

      // Reservation MUST be RELEASED (zero leak) and outbox MUST record COMPLETED compensation
      const resRow = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resRow.status, "RELEASED");

      const outbox = await listOwnerBudgetReleaseOutbox(pool, ownerId);
      assert.equal(outbox.length, 1);
      assert.equal(outbox[0]!.eventType, "WORKFLOW_FAILED_COMPENSATION");
      assert.equal(outbox[0]!.status, "COMPLETED");
    } finally {
      await app.close();
    }
  });

  test("BR-02 & BR-04: cancellation commits outbox atomically; simulated crash after commit recovers via worker restart", async () => {
    const { app, tx, realBudget, ownerId, procId, cookie } = await setupScenario("br02-04", {
      skipImmediateOutboxDrain: true, // Simulates process crash right after PostgreSQL commits CANCELLED + outbox
    });
    try {
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `br02-${procId}` },
      });
      const cancelRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "cancel", reason: "Owner cancelled before crash" },
      });
      assert.equal(cancelRes.statusCode, 200);
      assert.equal(cancelRes.json().workflow.status, "CANCELLED");

      // Immediately after "crash": workflow is CANCELLED, reservation still RESERVED, outbox is durably PENDING
      const resBefore = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resBefore.status, "RESERVED");
      const outboxBefore = await listOwnerBudgetReleaseOutbox(pool, ownerId);
      assert.equal(outboxBefore.length, 1);
      assert.equal(outboxBefore[0]!.eventType, "WORKFLOW_CANCELLED");
      assert.equal(outboxBefore[0]!.status, "PENDING");

      // Worker restarts and drains pending outbox -> reservation RELEASED and outbox COMPLETED
      const drained = await processBudgetReleaseOutbox(
        pool,
        { transaction: tx, budget: realBudget, now: () => T0 },
        { ownerId },
      );
      assert.equal(drained.claimed, 1);
      assert.equal(drained.completed, 1);

      const resAfter = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resAfter.status, "RELEASED");
      const outboxAfter = await listOwnerBudgetReleaseOutbox(pool, ownerId);
      assert.equal(outboxAfter[0]!.status, "COMPLETED");
      assert.ok(outboxAfter[0]!.processedAt);
    } finally {
      await app.close();
    }
  });

  test("BR-03: rejection commits WORKFLOW_REJECTED outbox atomically and drains cleanly", async () => {
    const { app, tx, realBudget, ownerId, procId, cookie } = await setupScenario("br03", {
      skipImmediateOutboxDrain: true,
    });
    try {
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `br03-${procId}` },
      });
      const rejRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "reject", reason: "Too expensive" },
      });
      assert.equal(rejRes.statusCode, 200);
      assert.equal(rejRes.json().workflow.status, "REJECTED");

      const outbox = await listOwnerBudgetReleaseOutbox(pool, ownerId);
      assert.equal(outbox[0]!.eventType, "WORKFLOW_REJECTED");
      assert.equal(outbox[0]!.status, "PENDING");

      const drained = await processBudgetReleaseOutbox(pool, { transaction: tx, budget: realBudget, now: () => T0 }, { ownerId });
      assert.equal(drained.completed, 1);
      const resRow = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resRow.status, "RELEASED");
    } finally {
      await app.close();
    }
  });

  test("BR-05: external BudgetGuard release failure preserves PENDING outbox, records last_error, schedules backoff retry & recovers", async () => {
    const { app, tx, realBudget, ownerId, procId, cookie } = await setupScenario("br05", {
      skipImmediateOutboxDrain: true,
    });
    try {
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `br05-${procId}` },
      });
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "cancel", reason: "Cancel with failing external release" },
      });

      // Inject failing BudgetGuard.release()
      const failingBudget: BudgetGuard = {
        ...realBudget,
        release: async () => {
          throw new Error("BUDGET_GUARD_NETWORK_TIMEOUT");
        },
      };
      const attempt1 = await processBudgetReleaseOutbox(
        pool,
        { transaction: tx, budget: failingBudget, now: () => T0, baseBackoffMs: 2_000 },
        { ownerId },
      );
      assert.equal(attempt1.claimed, 1);
      assert.equal(attempt1.retried, 1);
      assert.equal(attempt1.completed, 0);

      const outboxAfterFail = await listOwnerBudgetReleaseOutbox(pool, ownerId);
      assert.equal(outboxAfterFail[0]!.status, "PENDING");
      assert.equal(outboxAfterFail[0]!.attempts, 1);
      assert.match(String(outboxAfterFail[0]!.lastError), /BUDGET_GUARD_NETWORK_TIMEOUT/);

      // Before backoff elapses, worker claims 0
      const tooEarly = await processBudgetReleaseOutbox(
        pool,
        { transaction: tx, budget: realBudget, now: () => new Date(T0.getTime() + 500) },
        { ownerId },
      );
      assert.equal(tooEarly.claimed, 0);

      // After backoff elapses with healthy BudgetGuard, worker completes release
      const attempt2 = await processBudgetReleaseOutbox(
        pool,
        { transaction: tx, budget: realBudget, now: () => new Date(T0.getTime() + 5_000) },
        { ownerId },
      );
      assert.equal(attempt2.completed, 1);
      const resRow = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resRow.status, "RELEASED");
    } finally {
      await app.close();
    }
  });

  test("BR-06: two concurrent workers against the same PENDING event -> FOR UPDATE SKIP LOCKED ensures exact 1 claims & releases", async () => {
    const { app, tx, realBudget, ownerId, procId, cookie } = await setupScenario("br06", {
      skipImmediateOutboxDrain: true,
    });
    try {
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `br06-${procId}` },
      });
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "cancel", reason: "Concurrent worker race" },
      });

      const [w1, w2] = await Promise.all([
        processBudgetReleaseOutbox(pool, { transaction: tx, budget: realBudget, now: () => T0 }, { ownerId }),
        processBudgetReleaseOutbox(pool, { transaction: tx, budget: realBudget, now: () => T0 }, { ownerId }),
      ]);
      assert.equal(w1.claimed + w2.claimed, 1);
      assert.equal(w1.completed + w2.completed, 1);

      const resRow = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resRow.status, "RELEASED");
    } finally {
      await app.close();
    }
  });

  test("BR-07: worker crash AFTER external release succeeds but BEFORE marking COMPLETED recovers idempotently on retry", async () => {
    const { app, tx, realBudget, ownerId, procId, cookie } = await setupScenario("br07", {
      skipImmediateOutboxDrain: true,
    });
    try {
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: `br07-${procId}` },
      });
      await app.inject({
        method: "POST",
        url: `/api/procurements/${procId}/workflow`,
        headers: { cookie },
        payload: { action: "cancel", reason: "Crash after external release" },
      });

      // Attempt 1: BudgetGuard.release() SUCCEEDS, then worker crashes before marking outbox COMPLETED
      const crashedRun = await processBudgetReleaseOutbox(
        pool,
        {
          transaction: tx,
          budget: realBudget,
          now: () => T0,
          baseBackoffMs: 1_000,
          afterExternalRelease: async () => {
            throw new Error("WORKER_CRASH_BEFORE_COMPLETE_COMMIT");
          },
        },
        { ownerId },
      );
      assert.equal(crashedRun.retried, 1);
      assert.equal(crashedRun.completed, 0);

      // External reservation is ALREADY RELEASED, while outbox is safely PENDING for retry
      const resMid = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [procId])).rows[0]!;
      assert.equal(resMid.status, "RELEASED");

      // Attempt 2: Retry executes idempotent BudgetGuard.release() and marks outbox COMPLETED
      const retryRun = await processBudgetReleaseOutbox(
        pool,
        { transaction: tx, budget: realBudget, now: () => new Date(T0.getTime() + 5_000) },
        { ownerId },
      );
      assert.equal(retryRun.completed, 1);
      const outboxFinal = await listOwnerBudgetReleaseOutbox(pool, ownerId);
      assert.equal(outboxFinal[0]!.status, "COMPLETED");
      assert.equal(outboxFinal[0]!.attempts, 2);

      // Immutable audit table cannot be deleted
      await assert.rejects(
        () => pool.query("DELETE FROM budget_release_outbox_audit WHERE outbox_id = $1", [outboxFinal[0]!.id]),
        /immutable and append-only/,
      );
    } finally {
      await app.close();
    }
  });

  test("BR-08 & BR-09: reconciliation detects inconsistencies, safely repairs terminal orphans, escalates ambiguous states, and enforces owner isolation", async () => {
    const sA = await setupScenario("br08a", { skipImmediateOutboxDrain: true });
    const sB = await setupScenario("br08b", { skipImmediateOutboxDrain: true });
    try {
      // Owner A starts and cancels workflow (leaves active reservation on CANCELLED workflow)
      await sA.app.inject({
        method: "POST",
        url: `/api/procurements/${sA.procId}/workflow`,
        headers: { cookie: sA.cookie },
        payload: { action: "start", idempotency_key: `br08a-${sA.procId}` },
      });
      await sA.app.inject({
        method: "POST",
        url: `/api/procurements/${sA.procId}/workflow`,
        headers: { cookie: sA.cookie },
        payload: { action: "cancel", reason: "Orphaned reservation for reconciliation" },
      });

      // Owner B starts a normal AWAITING_OWNER_APPROVAL workflow, and we also test isolation
      await sB.app.inject({
        method: "POST",
        url: `/api/procurements/${sB.procId}/workflow`,
        headers: { cookie: sB.cookie },
        payload: { action: "start", idempotency_key: `br08b-${sB.procId}` },
      });

      // BR-09: Owner B reconciliation MUST see 0 of Owner A's findings and MUST NOT release Owner B's legitimate reservation
      const recB = await reconcileBudgetReservations(
        pool,
        { transaction: sB.tx, now: () => T0 },
        { ownerId: sB.ownerId, autoEnqueueSafeRepairs: true },
      );
      assert.equal(recB.findings.length, 0);
      const resB = (await pool.query("SELECT status FROM budget_reservations WHERE procurement_id = $1", [sB.procId])).rows[0]!;
      assert.equal(resB.status, "RESERVED");

      // Owner B cannot enqueue using Owner A's idempotency_key (owner isolation)
      const outboxA = await listOwnerBudgetReleaseOutbox(pool, sA.ownerId);
      const resAId = outboxA[0]!.reservationId;
      await assert.rejects(
        () =>
          enqueueBudgetReleaseOutbox(pool, {
            eventType: "RECONCILIATION_RELEASE",
            workflowId: null,
            procurementId: sB.procId,
            ownerId: sB.ownerId,
            reservationId: resAId,
            idempotencyKey: outboxA[0]!.idempotencyKey,
            now: T0,
          }),
        /BUDGET_RELEASE_OUTBOX_CONFLICT/,
      );

      // BR-08: Owner A reconciliation detects ACTIVE_RESERVATION_ON_TERMINAL_WORKFLOW and EXTERNAL_INTERNAL_LEDGER_MISMATCH
      const recA = await reconcileBudgetReservations(
        pool,
        { transaction: sA.tx, now: () => T0 },
        { ownerId: sA.ownerId, autoEnqueueSafeRepairs: true },
      );
      const kinds = recA.findings.map((f) => f.kind);
      assert.ok(kinds.includes("ACTIVE_RESERVATION_ON_TERMINAL_WORKFLOW"));
      assert.ok(kinds.includes("EXTERNAL_INTERNAL_LEDGER_MISMATCH"));

      // Drain Owner A's outbox -> reservation RELEASED
      const drainedA = await processBudgetReleaseOutbox(
        pool,
        { transaction: sA.tx, budget: sA.realBudget, now: () => T0 },
        { ownerId: sA.ownerId },
      );
      assert.equal(drainedA.completed, 1);
    } finally {
      await sA.app.close();
      await sB.app.close();
    }
  });
});
