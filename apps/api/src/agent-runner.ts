// Phase 2 — Persistent Live Agent Runner Loop & Execution Session Engine
// Integrates with SEYVIXA's existing Policy Gateway (`checkPolicy`), `BudgetGuard`,
// `InternalBudgetLedger`, `SupplierVerificationService`, `QuoteShield`, and `ActionTwin`.
// Lifecycle: PENDING -> RUNNING -> WAITING_FOR_APPROVAL -> APPROVED -> EXECUTING -> COMPLETED / FAILED / CANCELLED.
// Security invariants:
//   - Agents can NEVER bypass Policy Gateway tool checks or approve their own restricted actions.
//   - Every step appends an immutable row to `agent_execution_logs` with a shared `trace_id`.
//   - Supports idempotent session creation, crash resumption, exponential backoff retries, timeout, and cancellation.

import { randomBytes } from "node:crypto";
import { idSchema } from "@seyvixa/shared";
import type { BudgetGuard } from "@seyvixa/budget";
import type { Queryable } from "./agent-auth.ts";
import { checkPolicy, toCents } from "./policy.ts";
import { getOwnedProcurement, listPermissions, listQuotes } from "./owner-scope.ts";
import { verifyStoredQuoteReadOnly } from "./quote-shield.ts";
import { getSupplierVerification } from "./supplier-verification-service.ts";

export type AgentSessionStatus =
  | "PENDING"
  | "RUNNING"
  | "WAITING_FOR_APPROVAL"
  | "APPROVED"
  | "EXECUTING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export interface AgentExecutionLogEntry {
  readonly id: string;
  readonly sessionId: string;
  readonly traceId: string;
  readonly stepName: string;
  readonly level: "INFO" | "WARN" | "ERROR" | "AUDIT";
  readonly message: string;
  readonly detail: Record<string, unknown>;
  readonly createdAt: string;
}

export interface AgentExecutionSession {
  readonly id: string;
  readonly procurementId: string;
  readonly ownerId: string;
  readonly agentId: string | null;
  readonly traceId: string;
  readonly idempotencyKey: string | null;
  readonly status: AgentSessionStatus;
  readonly currentStep: string;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly nextRetryAt: string | null;
  readonly timeoutMs: number;
  readonly selectedSupplierId: string | null;
  readonly selectedQuoteId: string | null;
  readonly reservationId: string | null;
  readonly actionId: string | null;
  readonly recommendation: Record<string, unknown> | null;
  readonly executionReport: Record<string, unknown> | null;
  readonly lastError: string | null;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly logs: readonly AgentExecutionLogEntry[];
}

export interface AgentRunnerDeps {
  readonly integrityKey: string;
  readonly budget?: BudgetGuard;
  readonly now: () => Date;
  readonly baseBackoffMs?: number;
  /** Optional hook for deterministic timeout/failure testing. */
  readonly beforeStep?: (stepName: string) => Promise<void>;
  /** Optional authorized action executor invoked ONLY after explicit owner approval. */
  readonly onExecuteApproved?: (session: AgentExecutionSession) => Promise<{ externalRef?: string; summary: string }>;
}

export type RunnerResult =
  | { readonly ok: true; readonly session: AgentExecutionSession; readonly repeated?: boolean }
  | { readonly ok: false; readonly status: 400 | 403 | 404 | 409; readonly error: string; readonly message: string };

function toIsoOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function mapLog(row: Record<string, unknown>): AgentExecutionLogEntry {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    traceId: String(row.trace_id),
    stepName: String(row.step_name),
    level: String(row.level) as AgentExecutionLogEntry["level"],
    message: String(row.message),
    detail: (row.detail as Record<string, unknown>) ?? {},
    createdAt: toIsoOrNull(row.created_at) ?? "",
  };
}

async function loadSessionWithLogs(
  db: Queryable,
  sessionId: string,
  ownerId: string,
): Promise<AgentExecutionSession | null> {
  const sRes = await db.query(
    `SELECT * FROM agent_execution_sessions WHERE id = $1 AND owner_id = $2`,
    [sessionId, ownerId],
  );
  if (sRes.rows.length !== 1) return null;
  const r = sRes.rows[0]!;
  const lRes = await db.query(
    `SELECT * FROM agent_execution_logs WHERE session_id = $1 ORDER BY created_at ASC, id ASC`,
    [sessionId],
  );
  return {
    id: String(r.id),
    procurementId: String(r.procurement_id),
    ownerId: String(r.owner_id),
    agentId: r.agent_id ? String(r.agent_id) : null,
    traceId: String(r.trace_id),
    idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
    status: String(r.status) as AgentSessionStatus,
    currentStep: String(r.current_step),
    attemptCount: Number(r.attempt_count),
    maxAttempts: Number(r.max_attempts),
    nextRetryAt: toIsoOrNull(r.next_retry_at),
    timeoutMs: Number(r.timeout_ms),
    selectedSupplierId: r.selected_supplier_id ? String(r.selected_supplier_id) : null,
    selectedQuoteId: r.selected_quote_id ? String(r.selected_quote_id) : null,
    reservationId: r.reservation_id ? String(r.reservation_id) : null,
    actionId: r.action_id ? String(r.action_id) : null,
    recommendation: (r.recommendation as Record<string, unknown> | null) ?? null,
    executionReport: (r.execution_report as Record<string, unknown> | null) ?? null,
    lastError: r.last_error ? String(r.last_error) : null,
    startedAt: toIsoOrNull(r.started_at),
    completedAt: toIsoOrNull(r.completed_at),
    cancelledAt: toIsoOrNull(r.cancelled_at),
    createdAt: toIsoOrNull(r.created_at) ?? "",
    updatedAt: toIsoOrNull(r.updated_at) ?? "",
    logs: lRes.rows.map(mapLog),
  };
}

async function appendLog(
  db: Queryable,
  input: {
    sessionId: string;
    traceId: string;
    ownerId: string;
    stepName: string;
    level: "INFO" | "WARN" | "ERROR" | "AUDIT";
    message: string;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO agent_execution_logs (session_id, trace_id, owner_id, step_name, level, message, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      input.sessionId,
      input.traceId,
      input.ownerId,
      input.stepName,
      input.level,
      input.message,
      JSON.stringify(input.detail ?? {}),
    ],
  );
}

async function withTimeout<T>(fn: () => Promise<T>, timeoutMs: number, step: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`RUNNER_TIMEOUT: ${step} exceeded ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function createAgentExecutionSession(
  db: Queryable,
  input: {
    readonly ownerId: string;
    readonly procurementId: string;
    readonly agentId?: string;
    readonly idempotencyKey?: string;
    readonly maxAttempts?: number;
    readonly timeoutMs?: number;
    readonly now?: Date;
  },
): Promise<RunnerResult> {
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const procurementId = idSchema.parse(input.procurementId).toLowerCase();
  const now = input.now ?? new Date();

  const proc = await getOwnedProcurement(db, ownerId, procurementId);
  if (!proc) {
    return { ok: false, status: 404, error: "PROCUREMENT_NOT_FOUND", message: "Procurement not found for owner" };
  }

  const idem = input.idempotencyKey?.trim() || null;
  if (idem) {
    const existing = await db.query(
      `SELECT id FROM agent_execution_sessions WHERE idempotency_key = $1 AND owner_id = $2`,
      [idem, ownerId],
    );
    if (existing.rows.length === 1) {
      const session = await loadSessionWithLogs(db, String(existing.rows[0]!.id), ownerId);
      if (session) return { ok: true, session, repeated: true };
    }
  }

  let agentId = input.agentId ? idSchema.parse(input.agentId).toLowerCase() : null;
  if (!agentId) {
    const perms = await listPermissions(db, ownerId);
    const activePerm = perms.find((p) => p.revoked_at === null && p.scopes.includes("proposal:prepare")) ?? perms[0];
    agentId = activePerm?.agent_id ?? null;
  }

  const traceId = `trc_${randomBytes(12).toString("hex")}`;
  const res = await db.query(
    `INSERT INTO agent_execution_sessions
       (procurement_id, owner_id, agent_id, trace_id, idempotency_key, status, current_step, max_attempts, timeout_ms, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'PENDING', 'SESSION_CREATED', $6, $7, $8, $8)
     RETURNING id`,
    [
      procurementId,
      ownerId,
      agentId,
      traceId,
      idem,
      input.maxAttempts ?? 3,
      input.timeoutMs ?? 30_000,
      now,
    ],
  );
  const sessionId = String(res.rows[0]!.id);
  await appendLog(db, {
    sessionId,
    traceId,
    ownerId,
    stepName: "SESSION_CREATED",
    level: "AUDIT",
    message: `Execution session created for procurement ${procurementId}`,
    detail: { procurement_id: procurementId, agent_id: agentId, idempotency_key: idem },
  });

  const session = await loadSessionWithLogs(db, sessionId, ownerId);
  return { ok: true, session: session!, repeated: false };
}

export async function runAgentExecutionSession(
  db: Queryable,
  deps: AgentRunnerDeps,
  sessionId: string,
  ownerId: string,
): Promise<RunnerResult> {
  const cleanSessionId = idSchema.parse(sessionId).toLowerCase();
  const cleanOwnerId = idSchema.parse(ownerId).toLowerCase();
  const now = deps.now();

  const existing = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
  if (!existing) {
    return { ok: false, status: 404, error: "SESSION_NOT_FOUND", message: "Execution session not found for owner" };
  }
  if (existing.status === "CANCELLED" || existing.status === "COMPLETED") {
    return { ok: false, status: 409, error: "SESSION_TERMINAL", message: `Session is already ${existing.status}` };
  }
  if (existing.status === "WAITING_FOR_APPROVAL") {
    return { ok: true, session: existing };
  }

  const nextAttempt = existing.attemptCount + 1;
  await db.query(
    `UPDATE agent_execution_sessions
        SET status = 'RUNNING',
            current_step = 'POLICY_AND_PERMISSIONS',
            attempt_count = $2,
            started_at = COALESCE(started_at, $3),
            next_retry_at = NULL,
            last_error = NULL,
            updated_at = $3
      WHERE id = $1`,
    [cleanSessionId, nextAttempt, now],
  );
  await appendLog(db, {
    sessionId: cleanSessionId,
    traceId: existing.traceId,
    ownerId: cleanOwnerId,
    stepName: "RUNNER_STARTED",
    level: "INFO",
    message: `Starting runner attempt ${nextAttempt}/${existing.maxAttempts}`,
  });

  const runPipeline = async (): Promise<void> => {
    const checkCancelled = async () => {
      const cur = await db.query(`SELECT status FROM agent_execution_sessions WHERE id = $1`, [cleanSessionId]);
      if (cur.rows[0]?.status === "CANCELLED") {
        throw new Error("SESSION_CANCELLED_DURING_RUN");
      }
    };

    // Step 1: Validate procurement & agent tool permissions through Policy Gateway
    if (deps.beforeStep) await deps.beforeStep("POLICY_AND_PERMISSIONS");
    await checkCancelled();
    const proc = await getOwnedProcurement(db, cleanOwnerId, existing.procurementId);
    if (!proc) throw new Error("PROCUREMENT_NOT_FOUND");
    if (!existing.agentId) throw new Error("NO_AUTHORIZED_AGENT_ASSIGNED");

    const quoteReadPolicy = await checkPolicy(
      db,
      {
        caller: { kind: "agent", agentId: existing.agentId },
        tool: "QUOTE_READ",
        resource: "quotes/all",
        parameters: {},
      },
      deps.integrityKey,
      now,
    );
    if (quoteReadPolicy.decision !== "ALLOW") {
      const code = quoteReadPolicy.decision === "DENY" ? quoteReadPolicy.reasonCode : "TOOL_OUT_OF_SCOPE";
      await appendLog(db, {
        sessionId: cleanSessionId,
        traceId: existing.traceId,
        ownerId: cleanOwnerId,
        stepName: "POLICY_AND_PERMISSIONS",
        level: "AUDIT",
        message: `Policy Gateway denied agent tool QUOTE_READ (${code})`,
        detail: { reason_code: code },
      });
      throw new Error(`POLICY_DENIED:${code}`);
    }

    // Step 2: Collect quotes, check QuoteShield authenticity & Supplier Verification status
    if (deps.beforeStep) await deps.beforeStep("EVALUATE_SUPPLIERS_AND_QUOTES");
    await checkCancelled();
    const quotes = await listQuotes(db, cleanOwnerId, existing.procurementId);
    if (quotes.length === 0) {
      throw new Error("NO_SUPPLIER_QUOTATIONS_AVAILABLE");
    }

    const candidates: Array<{
      quoteId: string;
      supplierId: string;
      amountLkr: string;
      amountCents: bigint;
      quoteStatus: string;
      supplierVerificationStatus: string;
    }> = [];

    for (const q of quotes) {
      const qs = await verifyStoredQuoteReadOnly(db, {
        quoteId: q.id,
        procurementId: existing.procurementId,
        now,
      });
      const qsStatus = qs?.result.status ?? "UNSIGNED";
      const sv = await getSupplierVerification(db, cleanOwnerId, q.supplier_id, now);
      // Skip tampered/expired/revoked quotes and explicitly rejected suppliers
      if (qsStatus === "FAILED" || qsStatus === "REVOKED_KEY" || qsStatus === "EXPIRED") {
        continue;
      }
      // Blueprint 6.3: only suppliers with a VERIFIED eligibility status may be recommended.
      // Missing, UNVERIFIED, MANUAL_REVIEW, EXPIRED and REJECTED suppliers are excluded.
      if (!sv || sv.status !== "VERIFIED") {
        continue;
      }
      candidates.push({
        quoteId: q.id,
        supplierId: q.supplier_id,
        amountLkr: q.amount,
        amountCents: toCents(q.amount),
        quoteStatus: qsStatus,
        supplierVerificationStatus: sv.status,
      });
    }

    if (candidates.length === 0) {
      throw new Error("NO_ELIGIBLE_QUOTATIONS_AFTER_SECURITY_CHECKS");
    }

    // All remaining candidates are VERIFIED; pick the lowest exact-cent LKR price
    candidates.sort((a, b) =>
      a.amountCents < b.amountCents ? -1 : a.amountCents > b.amountCents ? 1 : 0,
    );
    const best = candidates[0]!;

    // Step 3: Policy check for PROPOSE_PURCHASE with exact quote total
    if (deps.beforeStep) await deps.beforeStep("PROPOSE_POLICY_CHECK");
    await checkCancelled();
    const proposePolicy = await checkPolicy(
      db,
      {
        caller: { kind: "agent", agentId: existing.agentId },
        tool: "PROPOSE_PURCHASE",
        resource: `quotes/${best.supplierId}`,
        parameters: { total_lkr: best.amountLkr },
      },
      deps.integrityKey,
      now,
    );
    if (proposePolicy.decision !== "ALLOW") {
      const code = proposePolicy.decision === "DENY" ? proposePolicy.reasonCode : "TOOL_OUT_OF_SCOPE";
      throw new Error(`POLICY_DENIED:${code}`);
    }

    // Step 4: Atomic BudgetGuard reservation (idempotent per session)
    if (deps.beforeStep) await deps.beforeStep("BUDGET_RESERVE");
    await checkCancelled();
    let reservationId: string | null = existing.reservationId;
    if (deps.budget && !reservationId) {
      const reserveRes = await deps.budget.reserve(
        existing.procurementId,
        existing.agentId,
        best.amountLkr,
        `runner:${cleanSessionId}:reserve`,
      );
      if (!reserveRes.ok) {
        throw new Error(`BUDGET_EXCEEDED: LKR ${best.amountLkr}${reserveRes.limit ? ` (${reserveRes.limit.source} ${reserveRes.limit.kind})` : ""}`);
      }
      reservationId = reserveRes.reservation.id;
    }

    // Step 5: Store recommendation & pause at mandatory human-in-the-loop WAITING_FOR_APPROVAL
    const recommendation = {
      supplier_id: best.supplierId,
      quote_id: best.quoteId,
      amount_lkr: best.amountLkr,
      quote_shield_status: best.quoteStatus,
      supplier_verification_status: best.supplierVerificationStatus,
      candidates_evaluated: candidates.length,
      requires_human_approval: true,
      generated_at: now.toISOString(),
    };

    await db.query(
      `UPDATE agent_execution_sessions
          SET status = 'WAITING_FOR_APPROVAL',
              current_step = 'WAITING_FOR_APPROVAL',
              selected_supplier_id = $2,
              selected_quote_id = $3,
              reservation_id = $4,
              recommendation = $5::jsonb,
              updated_at = $6
        WHERE id = $1`,
      [cleanSessionId, best.supplierId, best.quoteId, reservationId, JSON.stringify(recommendation), now],
    );

    await appendLog(db, {
      sessionId: cleanSessionId,
      traceId: existing.traceId,
      ownerId: cleanOwnerId,
      stepName: "WAITING_FOR_APPROVAL",
      level: "AUDIT",
      message: `Recommendation ready (supplier ${best.supplierId}, LKR ${best.amountLkr}); paused awaiting explicit owner approval`,
      detail: recommendation,
    });
  };

  try {
    await withTimeout(runPipeline, existing.timeoutMs, existing.currentStep);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "SESSION_CANCELLED_DURING_RUN") {
      const cancelled = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
      return { ok: true, session: cancelled! };
    }
    const baseMs = deps.baseBackoffMs ?? 1_000;
    const retryable = nextAttempt < existing.maxAttempts && !msg.startsWith("POLICY_DENIED:");
    const nextRetryAt = retryable ? new Date(now.getTime() + baseMs * Math.pow(2, nextAttempt - 1)) : null;

    await db.query(
      `UPDATE agent_execution_sessions
          SET status = 'FAILED',
              last_error = $2,
              next_retry_at = $3,
              updated_at = $4
        WHERE id = $1`,
      [cleanSessionId, msg, nextRetryAt, now],
    );
    await appendLog(db, {
      sessionId: cleanSessionId,
      traceId: existing.traceId,
      ownerId: cleanOwnerId,
      stepName: "RUNNER_FAILED",
      level: "ERROR",
      message: msg,
      detail: { attempt: nextAttempt, max_attempts: existing.maxAttempts, next_retry_at: nextRetryAt?.toISOString() ?? null },
    });
  }

  const finalSession = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
  return { ok: true, session: finalSession! };
}

/**
 * PROTOTYPE session decision. NOT the Blueprint 6.5 owner approval.
 *
 * This function has no HTTP route and no production caller (tests only). It records a decision for
 * an `agent_execution_sessions` row from a trusted `ownerId` argument. It does NOT verify an owner
 * wallet signature over the stored action hash, creates no `actions` record or execution ticket,
 * and calls no connector or chain unless `deps.onExecuteApproved` is supplied. Only the gateway
 * flow (`POST /api/actions/evaluate` + `POST /api/actions/execute`, signed approval) authorizes
 * a protected action. A session reaching COMPLETED here means "budget committed", not "purchase
 * approved or executed". Do not expose this behind an endpoint (Blueprint Section 7).
 */
export async function decideAgentExecutionSession(
  db: Queryable,
  deps: AgentRunnerDeps,
  input: {
    readonly sessionId: string;
    readonly ownerId: string;
    readonly decision: "APPROVE" | "REJECT";
    readonly notes?: string;
  },
): Promise<RunnerResult> {
  const cleanSessionId = idSchema.parse(input.sessionId).toLowerCase();
  const cleanOwnerId = idSchema.parse(input.ownerId).toLowerCase();
  const now = deps.now();

  // Lock the session row FOR UPDATE to prevent concurrent duplicate approvals / TOCTOU races
  const lockRes = await db.query(
    `SELECT id FROM agent_execution_sessions WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
    [cleanSessionId, cleanOwnerId],
  );
  if (lockRes.rows.length !== 1) {
    return { ok: false, status: 404, error: "SESSION_NOT_FOUND", message: "Execution session not found for owner" };
  }

  // Revalidate approver authority (user must still exist and hold role = 'owner')
  const approverRes = await db.query(`SELECT role FROM users WHERE id = $1`, [cleanOwnerId]);
  if (approverRes.rows.length !== 1 || String(approverRes.rows[0]!.role) !== "owner") {
    return {
      ok: false,
      status: 403,
      error: "APPROVER_AUTHORITY_REVOKED",
      message: "Requesting user no longer holds owner approval authority",
    };
  }

  const session = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
  if (!session) {
    return { ok: false, status: 404, error: "SESSION_NOT_FOUND", message: "Execution session not found for owner" };
  }
  if (session.status !== "WAITING_FOR_APPROVAL") {
    return {
      ok: false,
      status: 409,
      error: "INVALID_SESSION_STATE",
      message: `Expected WAITING_FOR_APPROVAL, found ${session.status}`,
    };
  }

  if (input.decision === "REJECT") {
    if (deps.budget && session.reservationId) {
      await deps.budget.release(session.reservationId);
    }
    await db.query(
      `UPDATE agent_execution_sessions
          SET status = 'CANCELLED',
              current_step = 'OWNER_REJECTED',
              cancelled_at = $2,
              last_error = $3,
              updated_at = $2
        WHERE id = $1`,
      [cleanSessionId, now, input.notes ?? "Rejected by owner"],
    );
    await appendLog(db, {
      sessionId: cleanSessionId,
      traceId: session.traceId,
      ownerId: cleanOwnerId,
      stepName: "OWNER_REJECTED",
      level: "AUDIT",
      message: "Owner rejected recommendation; reserved budget released",
      detail: { notes: input.notes ?? null, released_reservation_id: session.reservationId },
    });
    const updated = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
    return { ok: true, session: updated! };
  }

  // APPROVE -> Revalidate policy, quote authenticity & supplier verification at execution time (fixes VULN-3 TOCTOU)
  const failToctou = async (reasonCode: string, message: string): Promise<RunnerResult> => {
    if (deps.budget && session.reservationId) {
      await deps.budget.release(session.reservationId);
    }
    await db.query(
      `UPDATE agent_execution_sessions
          SET status = 'FAILED',
              current_step = 'EXECUTION_REVALIDATION_FAILED',
              last_error = $2,
              updated_at = $3
        WHERE id = $1`,
      [cleanSessionId, `${reasonCode}: ${message}`, now],
    );
    await appendLog(db, {
      sessionId: cleanSessionId,
      traceId: session.traceId,
      ownerId: cleanOwnerId,
      stepName: "EXECUTION_REVALIDATION_FAILED",
      level: "AUDIT",
      message: `Execution blocked by TOCTOU revalidation (${reasonCode}): ${message}`,
      detail: { reason_code: reasonCode, released_reservation_id: session.reservationId },
    });
    return { ok: false, status: 409, error: reasonCode, message };
  };

  if (!session.agentId || !session.selectedSupplierId || !session.selectedQuoteId) {
    return failToctou("INCOMPLETE_PROPOSAL_STATE", "Session is missing agent, supplier, or quote binding");
  }

  // Revalidate procurement still exists and belongs to the approving owner
  const ownedProc = await getOwnedProcurement(db, cleanOwnerId, session.procurementId);
  if (!ownedProc) {
    return failToctou("PROCUREMENT_OWNERSHIP_INVALID", "Procurement no longer exists or is not owned by approver");
  }

  // Revalidate budget reservation is still actively RESERVED (not released or expired)
  if (session.reservationId) {
    const resCheck = await db.query(
      `SELECT status FROM budget_reservations WHERE id = $1 AND procurement_id = $2`,
      [session.reservationId, session.procurementId],
    );
    if (resCheck.rows.length !== 1 || String(resCheck.rows[0]!.status) !== "RESERVED") {
      return failToctou(
        "BUDGET_RESERVATION_INVALID",
        `Budget reservation ${session.reservationId} is no longer RESERVED (found ${String(resCheck.rows[0]?.status ?? "MISSING")})`,
      );
    }
  }

  const proposedAmountLkr = String((session.recommendation as Record<string, unknown> | null)?.amount_lkr ?? "");
  const recheckPolicy = await checkPolicy(
    db,
    {
      caller: { kind: "agent", agentId: session.agentId },
      tool: "PROPOSE_PURCHASE",
      resource: `quotes/${session.selectedSupplierId}`,
      parameters: { total_lkr: proposedAmountLkr },
    },
    deps.integrityKey,
    now,
  );
  if (recheckPolicy.decision !== "ALLOW") {
    const code = recheckPolicy.decision === "DENY" ? recheckPolicy.reasonCode : "POLICY_DENIED";
    return failToctou(`POLICY_REVALIDATION_FAILED`, `Policy Gateway denied execution (${code})`);
  }

  const recheckQuote = await verifyStoredQuoteReadOnly(db, {
    quoteId: session.selectedQuoteId,
    procurementId: session.procurementId,
    now,
  });
  const qsStatus = recheckQuote?.result.status ?? "UNSIGNED";
  if (qsStatus === "FAILED" || qsStatus === "REVOKED_KEY" || qsStatus === "EXPIRED") {
    return failToctou("QUOTE_REVALIDATION_FAILED", `QuoteShield status is ${qsStatus} at execution time`);
  }

  const recheckSupplier = await getSupplierVerification(db, cleanOwnerId, session.selectedSupplierId, now);
  if (recheckSupplier && (recheckSupplier.status === "REJECTED" || recheckSupplier.status === "EXPIRED")) {
    return failToctou(
      "SUPPLIER_REVALIDATION_FAILED",
      `Supplier verification status is ${recheckSupplier.status} at execution time`,
    );
  }

  // APPROVE -> APPROVED -> EXECUTING -> COMPLETED (revalidated policy, quote & supplier at execution time)
  await db.query(
    `UPDATE agent_execution_sessions SET status = 'APPROVED', current_step = 'OWNER_APPROVED', updated_at = $2 WHERE id = $1`,
    [cleanSessionId, now],
  );
  await appendLog(db, {
    sessionId: cleanSessionId,
    traceId: session.traceId,
    ownerId: cleanOwnerId,
    stepName: "OWNER_APPROVED",
    level: "AUDIT",
    message: "Session decision APPROVE recorded (prototype runner decision; no wallet signature, not the gateway approval)",
    detail: { notes: input.notes ?? null },
  });

  await db.query(
    `UPDATE agent_execution_sessions SET status = 'EXECUTING', current_step = 'EXECUTING_AUTHORIZED_ACTION', updated_at = $2 WHERE id = $1`,
    [cleanSessionId, now],
  );

  try {
    let externalRef: string | null = null;
    let execSummary = "No external action executed (no executor configured); budget reservation committed only";
    if (deps.onExecuteApproved) {
      const execOut = await deps.onExecuteApproved(session);
      externalRef = execOut.externalRef ?? null;
      execSummary = execOut.summary;
    }
    if (deps.budget && session.reservationId) {
      await deps.budget.commit(session.reservationId);
    }

    const report = {
      session_id: cleanSessionId,
      trace_id: session.traceId,
      procurement_id: session.procurementId,
      selected_supplier_id: session.selectedSupplierId,
      selected_quote_id: session.selectedQuoteId,
      reservation_id: session.reservationId,
      external_ref: externalRef,
      summary: execSummary,
      completed_at: now.toISOString(),
    };

    await db.query(
      `UPDATE agent_execution_sessions
          SET status = 'COMPLETED',
              current_step = 'COMPLETED',
              execution_report = $2::jsonb,
              completed_at = $3,
              updated_at = $3
        WHERE id = $1`,
      [cleanSessionId, JSON.stringify(report), now],
    );
    await appendLog(db, {
      sessionId: cleanSessionId,
      traceId: session.traceId,
      ownerId: cleanOwnerId,
      stepName: "COMPLETED",
      level: "AUDIT",
      message: execSummary,
      detail: report,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (deps.budget && session.reservationId) {
      await deps.budget.release(session.reservationId);
    }
    await db.query(
      `UPDATE agent_execution_sessions SET status = 'FAILED', last_error = $2, updated_at = $3 WHERE id = $1`,
      [cleanSessionId, msg, now],
    );
    await appendLog(db, {
      sessionId: cleanSessionId,
      traceId: session.traceId,
      ownerId: cleanOwnerId,
      stepName: "EXECUTION_FAILED",
      level: "ERROR",
      message: msg,
    });
  }

  const finalSession = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
  return { ok: true, session: finalSession! };
}

export async function cancelAgentExecutionSession(
  db: Queryable,
  deps: AgentRunnerDeps,
  sessionId: string,
  ownerId: string,
  reason = "Cancelled by owner",
): Promise<RunnerResult> {
  const cleanSessionId = idSchema.parse(sessionId).toLowerCase();
  const cleanOwnerId = idSchema.parse(ownerId).toLowerCase();
  const now = deps.now();

  // Lock the session row FOR UPDATE to prevent concurrent duplicate approvals / TOCTOU races
  const lockRes = await db.query(
    `SELECT id FROM agent_execution_sessions WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
    [cleanSessionId, cleanOwnerId],
  );
  if (lockRes.rows.length !== 1) {
    return { ok: false, status: 404, error: "SESSION_NOT_FOUND", message: "Execution session not found for owner" };
  }

  // Revalidate approver authority (user must still exist and hold role = 'owner')
  const approverRes = await db.query(`SELECT role FROM users WHERE id = $1`, [cleanOwnerId]);
  if (approverRes.rows.length !== 1 || String(approverRes.rows[0]!.role) !== "owner") {
    return {
      ok: false,
      status: 403,
      error: "APPROVER_AUTHORITY_REVOKED",
      message: "Requesting user no longer holds owner approval authority",
    };
  }

  const session = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
  if (!session) {
    return { ok: false, status: 404, error: "SESSION_NOT_FOUND", message: "Execution session not found for owner" };
  }
  if (session.status === "COMPLETED" || session.status === "CANCELLED") {
    return { ok: false, status: 409, error: "SESSION_TERMINAL", message: `Cannot cancel ${session.status} session` };
  }

  if (deps.budget && session.reservationId) {
    await deps.budget.release(session.reservationId);
  }
  await db.query(
    `UPDATE agent_execution_sessions
        SET status = 'CANCELLED',
            current_step = 'CANCELLED',
            cancelled_at = $2,
            last_error = $3,
            updated_at = $2
      WHERE id = $1`,
    [cleanSessionId, now, reason],
  );
  await appendLog(db, {
    sessionId: cleanSessionId,
    traceId: session.traceId,
    ownerId: cleanOwnerId,
    stepName: "CANCELLED",
    level: "AUDIT",
    message: reason,
    detail: { released_reservation_id: session.reservationId },
  });

  const updated = await loadSessionWithLogs(db, cleanSessionId, cleanOwnerId);
  return { ok: true, session: updated! };
}

/**
 * Crash recovery: marks stale RUNNING sessions whose `updated_at + timeout_ms` has elapsed as FAILED
 * with an immediate retry window (if `attempt_count < max_attempts`), preventing stranded sessions after
 * process crashes without duplicating financial commitments.
 */
export async function recoverStaleRunningSessions(
  db: Queryable,
  now: Date = new Date(),
): Promise<number> {
  const res = await db.query(
    `UPDATE agent_execution_sessions
        SET status = 'FAILED',
            last_error = 'CRASH_RECOVERY: session timed out in RUNNING state',
            next_retry_at = CASE WHEN attempt_count < max_attempts THEN $1 ELSE NULL END,
            updated_at = $1
      WHERE status = 'RUNNING'
        AND updated_at + (timeout_ms * interval '1 millisecond') <= $1
      RETURNING id`,
    [now],
  );
  return res.rows.length;
}

/**
 * Background worker tick: recovers stale crashed sessions, then claims due PENDING or retryable
 * FAILED sessions (`next_retry_at <= now`) and runs them sequentially.
 */
export async function pollAndRunPendingSessions(
  db: Queryable,
  deps: AgentRunnerDeps,
  limit = 10,
): Promise<AgentExecutionSession[]> {
  const now = deps.now();
  await recoverStaleRunningSessions(db, now);
  const due = await db.query(
    `SELECT id, owner_id FROM agent_execution_sessions
      WHERE status = 'PENDING'
         OR (status = 'FAILED' AND next_retry_at IS NOT NULL AND next_retry_at <= $1 AND attempt_count < max_attempts)
      ORDER BY created_at ASC
      LIMIT $2
      FOR UPDATE SKIP LOCKED`,
    [now, limit],
  );
  const processed: AgentExecutionSession[] = [];
  for (const row of due.rows) {
    const res = await runAgentExecutionSession(db, deps, String(row.id), String(row.owner_id));
    if (res.ok) processed.push(res.session);
  }
  return processed;
}
