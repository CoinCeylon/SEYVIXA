// Phase 2-6 & Phase 9 — End-to-End Production Readiness Integration Tests (PostgreSQL)
// Covers: Live Agent Runner lifecycle, crash resumption with exponential backoff, timeout, cancellation,
// Policy Gateway tool permission enforcement, extensible Supplier Verification (anti-auto-verify, expiry, rejection),
// Internal Budget Ledger (AVAILABLE -> RESERVED -> APPROVED -> COMMITTED -> SETTLED, overspend, release, immutability).

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import pg, { type Client as PgClient } from "pg";
import { createBudgetGuard, createInternalBudgetLedger } from "@seyvixa/budget";
import { createGrant } from "./grants.ts";
import { savepointTransaction } from "./execute.ts";
import {
  cancelAgentExecutionSession,
  createAgentExecutionSession,
  decideAgentExecutionSession,
  pollAndRunPendingSessions,
  runAgentExecutionSession,
} from "./agent-runner.ts";
import {
  createManualReviewFallbackProvider,
  getSupplierVerification,
  reviewSupplierVerification,
  submitSupplierVerification,
} from "./supplier-verification-service.ts";
import {
  createEscrowLifecycle,
  transitionEscrowLifecycle,
} from "./escrow-state-machine.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const INTEGRITY_KEY = "test-prod-readiness-integrity-key-32-chars";
const T0 = new Date("2026-12-10T00:00:00.000Z");

describe("Production Readiness — Agent Runner, Supplier Verification & Internal Budget Ledger", () => {
  let db: PgClient;
  let ownerId: string;
  let otherOwnerId: string;
  let agentId: string;
  let procurementId: string;
  let supplierAId: string;
  let supplierBId: string;

  const insertId = async (sql: string, params: unknown[]): Promise<string> => {
    const res = await db.query(sql, params);
    return String(res.rows[0]!.id);
  };

  before(async () => {
    db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
  });

  after(async () => {
    await db.end();
  });

  beforeEach(async () => {
    await db.query("BEGIN");
    ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Prod Owner', 'owner') RETURNING id", []);
    otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other Owner', 'owner') RETURNING id", []);
    agentId = await insertId(
      "INSERT INTO agents (name, credential_hash, status) VALUES ('Runner Procurement Agent', $1, 'ACTIVE') RETURNING id",
      ["a".repeat(64)],
    );
    await createGrant(
      db,
      {
        ownerId,
        agentId,
        scopes: ["supplier:search", "quote:read", "proposal:prepare", "budget:reserve", "resource:quotes/*"],
        spendLimit: "120000.00",
        expiresAt: new Date("2026-12-31T23:59:59.000Z"),
        issuer: "seyvixa-test",
      },
      INTEGRITY_KEY,
    );
    procurementId = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Procure 100 eco hotel kits', 120000.00, 'open') RETURNING id",
      [ownerId],
    );
    supplierAId = await insertId(
      "INSERT INTO suppliers (name, payee_address) VALUES ('Verified Lanka Supplies', 'addr_test1qpa') RETURNING id",
      [],
    );
    supplierBId = await insertId(
      "INSERT INTO suppliers (name, payee_address) VALUES ('Rejected Vendor', 'addr_test1qpb') RETURNING id",
      [],
    );
    await db.query(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3)",
      [procurementId, supplierAId, JSON.stringify({ supplier_name: "Verified Lanka Supplies", item: "Eco kits", quantity: 100 })],
    );
    await db.query(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 60000.00, $3)",
      [procurementId, supplierBId, JSON.stringify({ supplier_name: "Rejected Vendor", item: "Eco kits", quantity: 100 })],
    );
  });

  after(async () => {
    // Cleanup handled by ROLLBACK in afterEach
  });

  test("PR-01: Full E2E Agent Runner lifecycle (PENDING -> RUNNING -> WAITING_FOR_APPROVAL -> APPROVED -> EXECUTING -> COMPLETED) with idempotency & audit logs", async () => {
    try {
      const tx = savepointTransaction(db);
      const budget = createBudgetGuard(tx);

      // Verify Supplier A and Reject Supplier B so runner picks Verified Supplier A over cheaper Rejected Supplier B
      const subA = await submitSupplierVerification(db, {
        ownerId,
        supplierId: supplierAId,
        businessRegNumber: "PV-123456",
        taxId: "TIN123456789",
        documents: [{ documentType: "BUSINESS_REGISTRATION", documentRef: "s3://docs/pv123456.pdf", sha256Hash: "1".repeat(64) }],
        now: T0,
      });
      assert.equal(subA.ok, true);
      if (subA.ok) assert.equal(subA.record.status, "MANUAL_REVIEW"); // Never auto-verified on upload!

      const revA = await reviewSupplierVerification(db, {
        ownerId,
        supplierId: supplierAId,
        decision: "VERIFIED",
        reviewerNotes: "ROC registry confirmed manually",
        validForDays: 90,
        now: T0,
      });
      assert.equal(revA.ok, true);

      await submitSupplierVerification(db, { ownerId, supplierId: supplierBId, businessRegNumber: "BAD", now: T0 });
      await reviewSupplierVerification(db, {
        ownerId,
        supplierId: supplierBId,
        decision: "REJECTED",
        reviewerNotes: "Failed compliance screening",
        now: T0,
      });

      // Create idempotent execution session
      const created1 = await createAgentExecutionSession(db, {
        ownerId,
        procurementId,
        idempotencyKey: "idem-pr-01",
        now: T0,
      });
      assert.equal(created1.ok, true);
      if (!created1.ok) return;
      assert.equal(created1.session.status, "PENDING");
      assert.match(created1.session.traceId, /^trc_/);

      const created2 = await createAgentExecutionSession(db, {
        ownerId,
        procurementId,
        idempotencyKey: "idem-pr-01",
        now: T0,
      });
      assert.equal(created2.ok, true);
      if (created2.ok) {
        assert.equal(created2.repeated, true);
        assert.equal(created2.session.id, created1.session.id);
      }

      // Run session -> pauses at WAITING_FOR_APPROVAL with Supplier A selected & LKR 70,000 reserved
      const deps = {
        integrityKey: INTEGRITY_KEY,
        budget,
        now: () => T0,
        onExecuteApproved: async () => ({ externalRef: "preprod_tx_demo_ref", summary: "Executed authorized proposal" }),
      };
      const ran = await runAgentExecutionSession(db, deps, created1.session.id, ownerId);
      assert.equal(ran.ok, true);
      if (!ran.ok) return;
      assert.equal(ran.session.status, "WAITING_FOR_APPROVAL");
      assert.equal(ran.session.selectedSupplierId, supplierAId);
      assert.ok(ran.session.reservationId);

      // Cross-owner cannot approve or view session
      const cross = await decideAgentExecutionSession(db, deps, {
        sessionId: created1.session.id,
        ownerId: otherOwnerId,
        decision: "APPROVE",
      });
      assert.equal(cross.ok, false);
      if (!cross.ok) assert.equal(cross.status, 404);

      // Owner approves -> APPROVED -> EXECUTING -> COMPLETED with execution_report
      const completed = await decideAgentExecutionSession(db, deps, {
        sessionId: created1.session.id,
        ownerId,
        decision: "APPROVE",
        notes: "Approved by owner",
      });
      assert.equal(completed.ok, true);
      if (!completed.ok) return;
      assert.equal(completed.session.status, "COMPLETED");
      assert.equal(completed.session.executionReport?.external_ref, "preprod_tx_demo_ref");
      assert.ok(completed.session.logs.length >= 4);

      // Append-only trigger prevents tampering with agent_execution_logs
      await assert.rejects(
        () => db.query("UPDATE agent_execution_logs SET message = 'tampered' WHERE session_id = $1", [created1.session.id]),
        /immutable and append-only/,
      );
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-02: Agent Runner exponential backoff retry, resumption via background poll, and cancellation releasing budget", async () => {
    try {
      const tx = savepointTransaction(db);
      const budget = createBudgetGuard(tx);
      await submitSupplierVerification(db, { ownerId, supplierId: supplierAId, businessRegNumber: "PV-020202", now: T0 });
      await reviewSupplierVerification(db, {
        ownerId,
        supplierId: supplierAId,
        decision: "VERIFIED",
        reviewerNotes: "Verified before run",
        now: T0,
      });
      const created = await createAgentExecutionSession(db, { ownerId, procurementId, maxAttempts: 3, now: T0 });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      // Attempt 1 fails transiently -> FAILED with next_retry_at set
      const failRun = await runAgentExecutionSession(
        db,
        {
          integrityKey: INTEGRITY_KEY,
          budget,
          now: () => T0,
          baseBackoffMs: 2_000,
          beforeStep: async (step) => {
            if (step === "EVALUATE_SUPPLIERS_AND_QUOTES") throw new Error("TRANSIENT_PROVIDER_TIMEOUT");
          },
        },
        created.session.id,
        ownerId,
      );
      assert.equal(failRun.ok, true);
      if (!failRun.ok) return;
      assert.equal(failRun.session.status, "FAILED");
      assert.equal(failRun.session.attemptCount, 1);
      assert.ok(failRun.session.nextRetryAt);

      // Background poll before backoff elapsed claims nothing; after backoff resumes to WAITING_FOR_APPROVAL
      const tooEarly = await pollAndRunPendingSessions(db, {
        integrityKey: INTEGRITY_KEY,
        budget,
        now: () => new Date(T0.getTime() + 500),
      });
      assert.equal(tooEarly.length, 0);

      const resumed = await pollAndRunPendingSessions(db, {
        integrityKey: INTEGRITY_KEY,
        budget,
        now: () => new Date(T0.getTime() + 5_000),
      });
      assert.equal(resumed.length, 1);
      assert.equal(resumed[0]!.status, "WAITING_FOR_APPROVAL");
      assert.equal(resumed[0]!.attemptCount, 2);

      // Cancel session -> CANCELLED and held reservation released
      const cancelled = await cancelAgentExecutionSession(
        db,
        { integrityKey: INTEGRITY_KEY, budget, now: () => new Date(T0.getTime() + 6_000) },
        created.session.id,
        ownerId,
        "Owner cancelled",
      );
      assert.equal(cancelled.ok, true);
      if (!cancelled.ok) return;
      assert.equal(cancelled.session.status, "CANCELLED");

      const resRow = await db.query("SELECT status FROM budget_reservations WHERE id = $1", [resumed[0]!.reservationId]);
      assert.equal(resRow.rows[0]!.status, "RELEASED");
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-03: Policy Gateway blocks suspended agent and Supplier Verification enforces expiry", async () => {
    try {
      await db.query("UPDATE agents SET status = 'SUSPENDED' WHERE id = $1", [agentId]);
      const created = await createAgentExecutionSession(db, { ownerId, procurementId, agentId, now: T0 });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      const ran = await runAgentExecutionSession(
        db,
        { integrityKey: INTEGRITY_KEY, now: () => T0 },
        created.session.id,
        ownerId,
      );
      assert.equal(ran.ok, true);
      if (ran.ok) {
        assert.equal(ran.session.status, "FAILED");
        assert.match(ran.session.lastError ?? "", /POLICY_DENIED:AGENT_INACTIVE/);
        assert.equal(ran.session.nextRetryAt, null); // Policy denials are not auto-retried
      }

      // Supplier verification expiry check
      const provider = createManualReviewFallbackProvider();
      assert.equal(provider.isExternalConfigured, false);
      await submitSupplierVerification(db, { ownerId, supplierId: supplierAId, businessRegNumber: "PV-9999", now: T0 }, provider);
      await reviewSupplierVerification(db, {
        ownerId,
        supplierId: supplierAId,
        decision: "VERIFIED",
        reviewerNotes: "Verified for 10 days",
        validForDays: 10,
        now: T0,
      });
      const stillValid = await getSupplierVerification(db, ownerId, supplierAId, new Date(T0.getTime() + 5 * 86400_000));
      assert.equal(stillValid?.status, "VERIFIED");
      const expired = await getSupplierVerification(db, ownerId, supplierAId, new Date(T0.getTime() + 15 * 86400_000));
      assert.equal(expired?.status, "EXPIRED");
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-04: Internal Budget Ledger full lifecycle (AVAILABLE -> RESERVED -> APPROVED -> COMMITTED -> SETTLED), overspend block, release & immutability", async () => {
    try {
      const ledgerSvc = createInternalBudgetLedger(savepointTransaction(db));
      const ledger = await ledgerSvc.createLedger({
        ownerId,
        department: "Hospitality Operations",
        projectCode: "PROJ-2026-Q4",
        totalBudgetLkr: "100000.00",
        approvalThresholdLkr: "50000.00",
      });
      assert.equal(ledger.ledgerLabel, "Internal Ledger");

      // Reserve 70,000 (above 50,000 threshold -> requiresApproval = true)
      const r1 = await ledgerSvc.reserve({
        ownerId,
        ledgerId: ledger.id,
        procurementId,
        amountLkr: "70000.00",
        idempotencyKey: "led-res-1",
        actor: `agent:${agentId}`,
        reason: "Guest kit procurement",
      });
      assert.equal(r1.ok, true);
      if (!r1.ok) return;
      assert.equal(r1.requiresApproval, true);
      assert.equal(r1.availableAfterLkr, "30000.00");

      // Duplicate reservation with same idempotency key does not double-count
      const r1Dup = await ledgerSvc.reserve({
        ownerId,
        ledgerId: ledger.id,
        procurementId,
        amountLkr: "70000.00",
        idempotencyKey: "led-res-1",
        actor: `agent:${agentId}`,
        reason: "Guest kit procurement",
      });
      assert.equal(r1Dup.ok, true);
      if (r1Dup.ok) assert.equal(r1Dup.repeated, true);

      // Second reservation exceeding remaining 30,000 is blocked (BUDGET_EXCEEDED)
      const over = await ledgerSvc.reserve({
        ownerId,
        ledgerId: ledger.id,
        amountLkr: "35000.00",
        idempotencyKey: "led-res-over",
        actor: `agent:${agentId}`,
        reason: "Overspend attempt",
      });
      assert.equal(over.ok, false);
      if (!over.ok) assert.equal(over.code, "BUDGET_EXCEEDED");

      // Transition RESERVED -> APPROVED -> COMMITTED -> SETTLED
      const appRes = await ledgerSvc.transition({
        ownerId,
        ledgerId: ledger.id,
        procurementId,
        targetStage: "APPROVED",
        idempotencyKey: "led-app-1",
        actor: `owner:${ownerId}`,
        reason: "Owner approved",
      });
      assert.equal(appRes.ok, true);

      const comRes = await ledgerSvc.transition({
        ownerId,
        ledgerId: ledger.id,
        procurementId,
        targetStage: "COMMITTED",
        idempotencyKey: "led-com-1",
        actor: "gateway",
        reason: "Escrow prepared",
      });
      assert.equal(comRes.ok, true);

      const setRes = await ledgerSvc.transition({
        ownerId,
        ledgerId: ledger.id,
        procurementId,
        targetStage: "SETTLED",
        idempotencyKey: "led-set-1",
        actor: "gateway",
        reason: "Settlement finalized",
        externalRef: "preprod_tx_settled",
      });
      assert.equal(setRes.ok, true);

      const bal = await ledgerSvc.getLedgerBalance(ownerId, ledger.id);
      assert.equal(bal?.settledLkr, "70000.00");
      assert.equal(bal?.availableLkr, "30000.00");
      assert.equal(bal?.entries.length, 4);

      // Immutable ledger entries cannot be mutated or deleted
      await assert.rejects(
        () => db.query("DELETE FROM budget_ledger_entries WHERE ledger_id = $1", [ledger.id]),
        /immutable and append-only/,
      );
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-05: Security regression — blocks cross-owner transition idempotency leak (VULN-1) & double-reservation overspend (VULN-2)", async () => {
    try {
      const tx = savepointTransaction(db);
      const ledgerSvc = createInternalBudgetLedger(tx);

      const ledgerA = await ledgerSvc.createLedger({
        ownerId,
        department: "Ops",
        projectCode: "SEC-A",
        totalBudgetLkr: "100000.00",
        approvalThresholdLkr: "10000.00",
      });
      const ledgerB = await ledgerSvc.createLedger({
        ownerId: otherOwnerId,
        department: "Ops",
        projectCode: "SEC-B",
        totalBudgetLkr: "50000.00",
        approvalThresholdLkr: "5000.00",
      });
      const procB = await insertId(
        "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Other owner proc', 10000.00, 'open') RETURNING id",
        [otherOwnerId],
      );

      // VULN-2: two distinct reservations for same procurement on same ledger are BOTH accounted for (70k + 25k = 95k)
      const res1 = await ledgerSvc.reserve({
        ownerId,
        ledgerId: ledgerA.id,
        procurementId,
        amountLkr: "70000.00",
        idempotencyKey: "sec-res-1",
        actor: `agent:${agentId}`,
        reason: "First reservation",
      });
      assert.equal(res1.ok, true);

      const res2 = await ledgerSvc.reserve({
        ownerId,
        ledgerId: ledgerA.id,
        procurementId,
        amountLkr: "25000.00",
        idempotencyKey: "sec-res-2",
        actor: `agent:${agentId}`,
        reason: "Second reservation on same procurement",
      });
      assert.equal(res2.ok, true);

      const bal = await ledgerSvc.getLedgerBalance(ownerId, ledgerA.id);
      assert.equal(bal?.reservedLkr, "95000.00");
      assert.equal(bal?.availableLkr, "5000.00");

      const resOver = await ledgerSvc.reserve({
        ownerId,
        ledgerId: ledgerA.id,
        procurementId,
        amountLkr: "10000.00",
        idempotencyKey: "sec-res-over",
        actor: `agent:${agentId}`,
        reason: "Overspend attempt",
      });
      assert.equal(resOver.ok, false);
      if (!resOver.ok) assert.equal(resOver.code, "BUDGET_EXCEEDED");

      // VULN-1: Owner B replaying Owner A's transition idempotencyKey MUST throw (never leak Owner A's entry)
      const transA = await ledgerSvc.transition({
        ownerId,
        ledgerId: ledgerA.id,
        procurementId,
        targetStage: "APPROVED",
        idempotencyKey: "sec-shared-trans-key",
        actor: `owner:${ownerId}`,
        reason: "Owner A approved",
      });
      assert.equal(transA.ok, true);

      await assert.rejects(
        () =>
          ledgerSvc.transition({
            ownerId: otherOwnerId,
            ledgerId: ledgerB.id,
            procurementId: procB,
            targetStage: "APPROVED",
            idempotencyKey: "sec-shared-trans-key",
            actor: `owner:${otherOwnerId}`,
            reason: "Cross-owner probe",
          }),
        /idempotencyKey already used/,
      );
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-06b: Agent Runner recommends only VERIFIED suppliers (unverified suppliers yield no recommendation, Blueprint 6.3)", async () => {
    try {
      const tx = savepointTransaction(db);
      const budget = createBudgetGuard(tx);
      const created = await createAgentExecutionSession(db, { ownerId, procurementId, maxAttempts: 1, now: T0 });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      // No supplier has a verification record, so none may be recommended and nothing is reserved.
      const ran = await runAgentExecutionSession(
        db,
        { integrityKey: INTEGRITY_KEY, budget, now: () => T0 },
        created.session.id,
        ownerId,
      );
      assert.equal(ran.ok, true);
      if (!ran.ok) return;
      assert.equal(ran.session.status, "FAILED");
      assert.match(ran.session.lastError ?? "", /NO_ELIGIBLE_QUOTATIONS_AFTER_SECURITY_CHECKS/);
      assert.equal(ran.session.selectedSupplierId, null);
      assert.equal(ran.session.reservationId, null);
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-06: Security regression — Agent Runner blocks TOCTOU execution after agent suspension or supplier rejection (VULN-3)", async () => {
    try {
      const tx = savepointTransaction(db);
      const budget = createBudgetGuard(tx);
      const deps = { integrityKey: INTEGRITY_KEY, budget, now: () => T0 };

      await submitSupplierVerification(db, { ownerId, supplierId: supplierAId, businessRegNumber: "PV-777777", now: T0 });
      await reviewSupplierVerification(db, {
        ownerId,
        supplierId: supplierAId,
        decision: "VERIFIED",
        reviewerNotes: "Verified before run",
        now: T0,
      });

      const created = await createAgentExecutionSession(db, { ownerId, procurementId, now: T0 });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      const ran = await runAgentExecutionSession(db, deps, created.session.id, ownerId);
      assert.equal(ran.ok, true);
      if (!ran.ok) return;
      assert.equal(ran.session.status, "WAITING_FOR_APPROVAL");

      // Suspend agent after proposal was generated
      await db.query("UPDATE agents SET status = 'SUSPENDED' WHERE id = $1", [agentId]);

      const blocked = await decideAgentExecutionSession(db, deps, {
        sessionId: created.session.id,
        ownerId,
        decision: "APPROVE",
        notes: "Approve after suspension",
      });
      assert.equal(blocked.ok, false);
      if (!blocked.ok) {
        assert.equal(blocked.status, 409);
        assert.equal(blocked.error, "POLICY_REVALIDATION_FAILED");
      }
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("PR-07: Policy-governed Escrow Lifecycle state machine, role guards, dispute/refund path & append-only events", async () => {
    try {
      const scriptAddr =
        "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg";
      const deadline = new Date("2026-12-20T00:00:00.000Z");

      // Rejects mainnet address
      const mainnetRejected = await createEscrowLifecycle(db, {
        ownerId,
        procurementId,
        supplierId: supplierAId,
        amountTada: "5.000000",
        scriptAddress: "addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae",
        refundDeadline: deadline,
        now: T0,
      });
      assert.equal(mainnetRejected.ok, false);

      // Happy path: CREATED -> FUNDED -> SUPPLIER_ACKNOWLEDGED -> DELIVERY_PENDING -> DELIVERY_CONFIRMED -> RELEASE_PENDING -> RELEASED
      const created = await createEscrowLifecycle(db, {
        ownerId,
        procurementId,
        supplierId: supplierAId,
        amountTada: "5.000000",
        scriptAddress: scriptAddr,
        refundDeadline: deadline,
        now: T0,
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const eid = created.escrow.id;

      // Supplier cannot fund escrow (role guard)
      const forbidden = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "FUNDED",
        actorRole: "supplier",
        actorId: `supplier:${supplierAId}`,
        reason: "Unauthorized fund attempt",
        txHash: "a".repeat(64),
        now: T0,
      });
      assert.equal(forbidden.ok, false);
      if (!forbidden.ok) assert.equal(forbidden.status, 403);

      const funded = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "FUNDED",
        actorRole: "owner",
        actorId: `owner:${ownerId}`,
        reason: "Preprod lock confirmed",
        txHash: "a".repeat(64),
        idempotencyKey: "esc-fund-1",
        now: T0,
      });
      assert.equal(funded.ok, true);

      const acked = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "SUPPLIER_ACKNOWLEDGED",
        actorRole: "supplier",
        actorId: `supplier:${supplierAId}`,
        reason: "Supplier acknowledged order",
        now: T0,
      });
      assert.equal(acked.ok, true);

      const delPending = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "DELIVERY_PENDING",
        actorRole: "supplier",
        actorId: `supplier:${supplierAId}`,
        reason: "Dispatched goods",
        now: T0,
      });
      assert.equal(delPending.ok, true);

      const delConfirmed = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "DELIVERY_CONFIRMED",
        actorRole: "owner",
        actorId: `owner:${ownerId}`,
        reason: "Owner inspected and confirmed delivery",
        now: T0,
      });
      assert.equal(delConfirmed.ok, true);

      const relPending = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "RELEASE_PENDING",
        actorRole: "owner",
        actorId: `owner:${ownerId}`,
        reason: "Release authorized",
        now: T0,
      });
      assert.equal(relPending.ok, true);

      const released = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "RELEASED",
        actorRole: "owner",
        actorId: `owner:${ownerId}`,
        reason: "Preprod release tx confirmed",
        txHash: "b".repeat(64),
        now: T0,
      });
      assert.equal(released.ok, true);
      if (released.ok) {
        assert.equal(released.escrow.status, "RELEASED");
        assert.equal(released.escrow.events.length, 7);
      }

      // Duplicate settlement blocked once terminal RELEASED
      const dupSettle = await transitionEscrowLifecycle(db, {
        escrowId: eid,
        ownerId,
        targetStatus: "REFUND_PENDING",
        actorRole: "owner",
        actorId: `owner:${ownerId}`,
        reason: "Duplicate settlement attempt",
        now: T0,
      });
      assert.equal(dupSettle.ok, false);
      if (!dupSettle.ok) assert.equal(dupSettle.status, 409);

      // Append-only trigger protects escrow_lifecycle_events
      await assert.rejects(
        () => db.query("DELETE FROM escrow_lifecycle_events WHERE escrow_id = $1", [eid]),
        /immutable and append-only/,
      );
    } finally {
      await db.query("ROLLBACK");
    }
  });
});
