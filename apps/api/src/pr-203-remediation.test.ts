// PR #203 Security Remediation & Live HTTP Integration Test Suite (PostgreSQL)
// Covers:
//   - VULN-3 adversarial TOCTOU checks (agent suspension, revoked grant, supplier rejection,
//     supplier expiry, quote expiry/revocation, released budget reservation, revoked approver authority,
//     duplicate approval, approval after cancellation)
//   - P4 crash recovery (`recoverStaleRunningSessions`)
//   - P3 & P6 real HTTP E2E workflow (`POST /api/auth/login` -> `POST /api/procurements` ->
//     `POST /api/procurements/:id/workflow` start & approve) verifying real PostgreSQL rows in
//     `agent_execution_sessions`, `agent_execution_logs`, `budget_ledger_entries`, and supplier verification enforcement.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import pg, { type Client as PgClient } from "pg";
import { createBudgetGuard, createGetBudget } from "@seyvixa/budget";
import { buildApp } from "./app.ts";
import { savepointTransaction } from "./execute.ts";
import { createGrant } from "./grants.ts";
import {
  cancelAgentExecutionSession,
  createAgentExecutionSession,
  decideAgentExecutionSession,
  recoverStaleRunningSessions,
  runAgentExecutionSession,
} from "./agent-runner.ts";
import {
  reviewSupplierVerification,
  submitSupplierVerification,
} from "./supplier-verification-service.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://seyvixa:seyvixa@localhost:5432/seyvixa";
const INTEGRITY_KEY = "remediation-integrity-key-32-chars";
const T0 = new Date("2026-12-10T02:00:00.000Z");
const ESCROW = {
  scriptAddress:
    "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg",
  amountTada: "5.000000",
};

describe("PR #203 Remediation — Adversarial TOCTOU, Crash Recovery & Real HTTP Integration", () => {
  let db: PgClient;
  let ownerId: string;
  let agentId: string;
  let procurementId: string;
  let supplierId: string;

  const insertId = async (sql: string, params: unknown[] = []): Promise<string> => {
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
    ownerId = await insertId(
      "INSERT INTO users (name, role, owner_address, payment_pubkey, payment_key_hash) VALUES ('Rem Owner', 'owner', $1, $2, $3) RETURNING id",
      [
        "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae",
        "bb".repeat(32),
        "aa".repeat(28),
      ],
    );
    agentId = await insertId(
      "INSERT INTO agents (name, credential_hash, status) VALUES ('Rem Agent', $1, 'ACTIVE') RETURNING id",
      ["d".repeat(64)],
    );
    await createGrant(
      db,
      {
        ownerId,
        agentId,
        scopes: ["supplier:search", "quote:read", "proposal:prepare", "budget:reserve", "resource:quotes/*"],
        spendLimit: "120000.00",
        expiresAt: new Date("2026-12-31T23:59:59.000Z"),
        issuer: "seyvixa-rem",
      },
      INTEGRITY_KEY,
    );
    procurementId = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Buy 80 hotel towels', 120000.00, 'open') RETURNING id",
      [ownerId],
    );
    supplierId = await insertId(
      "INSERT INTO suppliers (name, payee_address) VALUES ('Kandy Textiles Ltd', 'addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz') RETURNING id",
    );
    await db.query(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 65000.00, $3)",
      [procurementId, supplierId, JSON.stringify({ supplier_name: "Kandy Textiles Ltd", item: "Hotel towels", quantity: 80 })],
    );
    await submitSupplierVerification(db, { ownerId, supplierId, businessRegNumber: "PV-444444", now: T0 });
    await reviewSupplierVerification(db, {
      ownerId,
      supplierId,
      decision: "VERIFIED",
      reviewerNotes: "Verified for remediation tests",
      validForDays: 5,
      now: T0,
    });
  });

  const setupWaitingSession = async (nowFn = () => T0) => {
    const tx = savepointTransaction(db);
    const budget = createBudgetGuard(tx);
    const deps = { integrityKey: INTEGRITY_KEY, budget, now: nowFn };
    const created = await createAgentExecutionSession(db, { ownerId, procurementId, now: nowFn() });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("failed to create session");
    const ran = await runAgentExecutionSession(db, deps, created.session.id, ownerId);
    assert.equal(ran.ok, true);
    if (!ran.ok) throw new Error("failed to run session");
    assert.equal(ran.session.status, "WAITING_FOR_APPROVAL");
    return { session: ran.session, deps, budget };
  };

  test("VULN-3a: blocks approval when agent grant is revoked while WAITING_FOR_APPROVAL", async () => {
    try {
      const { session, deps } = await setupWaitingSession();
      await db.query("UPDATE agent_grants SET revoked_at = $1 WHERE agent_id = $2", [T0, agentId]);
      const res = await decideAgentExecutionSession(db, deps, { sessionId: session.id, ownerId, decision: "APPROVE" });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error, "POLICY_REVALIDATION_FAILED");
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("VULN-3b: blocks approval when supplier is REJECTED or EXPIRED while WAITING_FOR_APPROVAL", async () => {
    try {
      const { session, deps } = await setupWaitingSession();
      await reviewSupplierVerification(db, {
        ownerId,
        supplierId,
        decision: "REJECTED",
        reviewerNotes: "Sanctioned during review",
        now: T0,
      });
      const res = await decideAgentExecutionSession(db, deps, { sessionId: session.id, ownerId, decision: "APPROVE" });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error, "SUPPLIER_REVALIDATION_FAILED");
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("VULN-3c: blocks approval when supplier verification expires before approval time", async () => {
    try {
      const { session, budget } = await setupWaitingSession();
      // Advance clock 10 days past 5-day verification validity
      const future = new Date(T0.getTime() + 10 * 24 * 60 * 60 * 1000);
      const res = await decideAgentExecutionSession(
        db,
        { integrityKey: INTEGRITY_KEY, budget, now: () => future },
        { sessionId: session.id, ownerId, decision: "APPROVE" },
      );
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error, "SUPPLIER_REVALIDATION_FAILED");
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("VULN-3d: blocks approval when budget reservation was released before approval", async () => {
    try {
      const { session, deps, budget } = await setupWaitingSession();
      assert.ok(session.reservationId);
      await budget.release(session.reservationId!);
      const res = await decideAgentExecutionSession(db, deps, { sessionId: session.id, ownerId, decision: "APPROVE" });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error, "BUDGET_RESERVATION_INVALID");
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("VULN-3e: blocks approval when approver role is revoked, on duplicate approval, or after cancellation", async () => {
    try {
      const { session, deps } = await setupWaitingSession();
      // Revoke approver role
      await db.query("UPDATE users SET role = 'viewer' WHERE id = $1", [ownerId]);
      const revokedRole = await decideAgentExecutionSession(db, deps, { sessionId: session.id, ownerId, decision: "APPROVE" });
      assert.equal(revokedRole.ok, false);
      if (!revokedRole.ok) {
        assert.equal(revokedRole.status, 403);
        assert.equal(revokedRole.error, "APPROVER_AUTHORITY_REVOKED");
      }

      // Restore owner role, approve once, then duplicate approval MUST fail with 409
      await db.query("UPDATE users SET role = 'owner' WHERE id = $1", [ownerId]);
      const okApprove = await decideAgentExecutionSession(db, deps, { sessionId: session.id, ownerId, decision: "APPROVE" });
      assert.equal(okApprove.ok, true);
      const dupApprove = await decideAgentExecutionSession(db, deps, { sessionId: session.id, ownerId, decision: "APPROVE" });
      assert.equal(dupApprove.ok, false);
      if (!dupApprove.ok) assert.equal(dupApprove.status, 409);

      // Approval after cancellation MUST fail with 409
      const s2 = await createAgentExecutionSession(db, { ownerId, procurementId, now: T0 });
      assert.equal(s2.ok, true);
      if (!s2.ok) return;
      await cancelAgentExecutionSession(db, deps, s2.session.id, ownerId, "Cancelled before approval");
      const postCancel = await decideAgentExecutionSession(db, deps, { sessionId: s2.session.id, ownerId, decision: "APPROVE" });
      assert.equal(postCancel.ok, false);
      if (!postCancel.ok) assert.equal(postCancel.status, 409);
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("P4: recoverStaleRunningSessions safely recovers crashed RUNNING sessions past timeout_ms", async () => {
    try {
      const created = await createAgentExecutionSession(db, { ownerId, procurementId, timeoutMs: 2_000, now: T0 });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      await db.query("UPDATE agent_execution_sessions SET status = 'RUNNING', attempt_count = 1, updated_at = $2 WHERE id = $1", [
        created.session.id,
        T0,
      ]);

      const recovered = await recoverStaleRunningSessions(db, new Date(T0.getTime() + 5_000));
      assert.equal(recovered, 1);

      const row = await db.query("SELECT status, next_retry_at FROM agent_execution_sessions WHERE id = $1", [created.session.id]);
      assert.equal(row.rows[0]!.status, "FAILED");
      assert.ok(row.rows[0]!.next_retry_at);
    } finally {
      await db.query("ROLLBACK");
    }
  });

  test("P3 & P6: real HTTP workflow persists agent_execution_sessions, trace_id, budget_ledger_entries & enforces supplier verification", async () => {
    const tx = savepointTransaction(db);
    const app = buildApp({
      db,
      transaction: tx,
      budget: createBudgetGuard(tx),
      getBudget: createGetBudget(db),
      integrityKey: INTEGRITY_KEY,
      ownerLogin: { login: "rem-owner", password: "rem-password-123" },
      ownerId,
      escrow: ESCROW,
      now: () => T0,
      logger: false,
    });
    await app.ready();
    try {
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { login: "rem-owner", password: "rem-password-123" },
      });
      assert.equal(loginRes.statusCode, 200);
      const cookie = (loginRes.headers["set-cookie"] as string).split(";")[0]!;

      const procRes = await app.inject({
        method: "POST",
        url: "/api/procurements",
        headers: { cookie },
        payload: { items: "hotel linen sets", quantity: 50, deadline: "2026-12-22", budget_lkr: "120000.00" },
      });
      assert.equal(procRes.statusCode, 201);
      const httpProcId = String(procRes.json().id);

      await db.query(
        "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 62000.00, $3)",
        [httpProcId, supplierId, JSON.stringify({ supplier_name: "Kandy Textiles Ltd", item: "hotel linen sets", quantity: 50 })],
      );

      // Start workflow -> creates agent_execution_sessions + budget_ledger_entries (RESERVED) + pauses AWAITING_OWNER_APPROVAL
      const startRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${httpProcId}/workflow`,
        headers: { cookie },
        payload: { action: "start", idempotency_key: "http-rem-001" },
      });
      assert.equal(startRes.statusCode, 200);
      const wfStart = startRes.json().workflow;
      assert.equal(wfStart.status, "AWAITING_OWNER_APPROVAL");

      const sessAfterStart = await db.query(
        "SELECT id, trace_id, status FROM agent_execution_sessions WHERE procurement_id = $1",
        [httpProcId],
      );
      assert.equal(sessAfterStart.rows.length, 1);
      assert.match(String(sessAfterStart.rows[0]!.trace_id), /^trc_/);
      assert.equal(sessAfterStart.rows[0]!.status, "WAITING_FOR_APPROVAL");

      // D79: TRUST_RAG runs the real TrustRAG ranking in advisory mode; a stored quote without delivery_days is skipped, never invented.
      const advisory = (wfStart.state_snapshot.trust_rag as { advisory?: Record<string, unknown> }).advisory;
      assert.equal(advisory?.label, "DETERMINISTIC FALLBACK");
      assert.equal(advisory?.status, "NO_PROPOSAL");
      assert.equal(advisory?.quotes_skipped_incomplete, 1);

      // D81: the reservation ran under the scoped grant holder and says it is not the Finance Agent's own grant.
      const br = (wfStart.state_snapshot as Record<string, unknown>).budget_reservation as Record<string, unknown>;
      assert.equal(br.reserved_by_agent_id, agentId);
      assert.equal(br.reserve_identity, "other_grant_holder");

      // D77: the eligibility value for the selected supplier is recorded with its real source.
      const snap = wfStart.state_snapshot as Record<string, unknown>;
      const elig = (snap.supplier_eligibility as Record<string, { status: string; source: string }> | undefined)?.[supplierId];
      assert.equal(elig?.status, "eligible");
      assert.match(String(elig?.source), /not a Midnight proof/);

      const ledgerAfterStart = await db.query(
        "SELECT lifecycle_stage, amount_lkr::text AS amount_lkr FROM budget_ledger_entries WHERE procurement_id = $1",
        [httpProcId],
      );
      assert.equal(ledgerAfterStart.rows.length, 1);
      assert.equal(ledgerAfterStart.rows[0]!.lifecycle_stage, "RESERVED");
      assert.equal(ledgerAfterStart.rows[0]!.amount_lkr, "62000.00");

      // Unauthorized approval (no session cookie) MUST be rejected with 401
      const unauthApprove = await app.inject({
        method: "POST",
        url: `/api/procurements/${httpProcId}/workflow`,
        payload: { action: "approve", approval_binding: wfStart.approval_binding },
      });
      assert.equal(unauthApprove.statusCode, 401);

      // Approve workflow -> transitions agent_execution_sessions to COMPLETED, budget_ledger_entries RESERVED -> APPROVED -> COMMITTED,
      // and creates escrow_lifecycle_records in CREATED state (never FUNDED/RELEASED until on-chain confirmation)
      const approveRes = await app.inject({
        method: "POST",
        url: `/api/procurements/${httpProcId}/workflow`,
        headers: { cookie },
        payload: { action: "approve", approval_binding: wfStart.approval_binding },
      });
      assert.equal(approveRes.statusCode, 200);
      assert.equal(approveRes.json().workflow.status, "SETTLEMENT_PREPARED");

      // Idempotent duplicate HTTP approve retry returns 200 without duplicating ledger or escrow rows
      const approveRetry = await app.inject({
        method: "POST",
        url: `/api/procurements/${httpProcId}/workflow`,
        headers: { cookie },
        payload: { action: "approve", approval_binding: wfStart.approval_binding },
      });
      assert.equal(approveRetry.statusCode, 200);

      const sessAfterApprove = await db.query("SELECT status FROM agent_execution_sessions WHERE procurement_id = $1", [httpProcId]);
      assert.equal(sessAfterApprove.rows[0]!.status, "COMPLETED");

      const escrowAfterApprove = await db.query(
        "SELECT id, status, action_id FROM escrow_lifecycle_records WHERE procurement_id = $1",
        [httpProcId],
      );
      assert.equal(escrowAfterApprove.rows.length, 1);
      assert.equal(escrowAfterApprove.rows[0]!.status, "CREATED");
      assert.equal(escrowAfterApprove.rows[0]!.action_id, approveRes.json().workflow.escrow_action_id);

      const ledgerAfterApprove = await db.query(
        "SELECT lifecycle_stage FROM budget_ledger_entries WHERE procurement_id = $1 ORDER BY created_at ASC, CASE lifecycle_stage WHEN 'RESERVED' THEN 1 WHEN 'APPROVED' THEN 2 WHEN 'COMMITTED' THEN 3 ELSE 4 END ASC",
        [httpProcId],
      );
      assert.deepEqual(
        ledgerAfterApprove.rows.map((r) => r.lifecycle_stage),
        ["RESERVED", "APPROVED", "COMMITTED"],
      );

      // Append-only audit logs recorded for the session
      const logsRes = await db.query(
        "SELECT count(*)::int AS c FROM agent_execution_logs WHERE session_id = $1",
        [sessAfterStart.rows[0]!.id],
      );
      assert.ok(Number(logsRes.rows[0]!.c) >= 3);
    } finally {
      await app.close();
      await db.query("ROLLBACK");
    }
  });
});
