// Connected Owner-Controlled AI Procurement Workflow Orchestrator
// Connects all 6 frozen AI capabilities + Policy Gateway + BudgetGuard + Owner Approval + Escrow Prep + Receipt
// into one persistent, idempotent, owner-isolated workflow without redesigning frozen AI algorithms.

import {
  WORKFLOW_STEPS,
  type BudgetSummary,
  type ProcurementWorkflow,
  type WorkflowControlRequest,
  type WorkflowEvent,
  type WorkflowEventStatus,
  type WorkflowStatus,
  type WorkflowStep,
  type WorkflowStepSummary,
  agentEligibilityFromVerification,
} from "@seyvixa/shared";
import { createInternalBudgetLedger, type BudgetGuard, type TxClient } from "@seyvixa/budget";
import type { Queryable } from "./agent-auth.ts";
import type { ExecuteTransaction } from "./execute.ts";
import {
  InvalidActionRequest,
  insertActionWithEvent,
  prepareAction,
  type EscrowConfig,
} from "./actions.ts";
import { simulateAction, type ActionTwinExplanationEnhancer } from "./action-twin.ts";
import { createAgentExecutionSession, runAgentExecutionSession } from "./agent-runner.ts";
import { getSupplierVerification } from "./supplier-verification-service.ts";
import { selectReserveGrant } from "./reserve-grant.ts";
import type { LlmProvider } from "@seyvixa/agents/llm-provider";
import { runTrustRagAdvisory } from "./trust-rag-advisory.ts";
import {
  createEscrowLifecycle,
  getEscrowLifecycleByProcurement,
  transitionEscrowLifecycle,
} from "./escrow-state-machine.ts";
import {
  enqueueBudgetReleaseOutbox,
  processBudgetReleaseOutbox,
} from "./budget-recovery.ts";
import {
  getOwnedProcurement,
  getOwnerWallet,
  listDecisionLog,
  listPermissions,
  listQuotes,
  settlementSummary,
} from "./owner-scope.ts";
import { toCents } from "./policy.ts";
import { verifyStoredQuoteReadOnly } from "./quote-shield.ts";
import { listSourceXSearchRuns } from "./sourcex-live.ts";

export interface WorkflowDeps {
  readonly integrityKey: string;
  readonly escrow?: EscrowConfig;
  readonly budget?: BudgetGuard;
  readonly getBudget?: (procurementId: string) => Promise<BudgetSummary>;
  /** Real PostgreSQL transaction wrapper (`poolTransaction(pool)` in prod, `savepointTransaction(db)` in tests). */
  readonly transaction?: ExecuteTransaction;
  readonly actionTwinExplainer?: ActionTwinExplanationEnhancer;
  /** D80: optional LLM for the advisory TRUST_RAG ranking; null/absent = deterministic fallback. */
  readonly trustRagLlmProvider?: LlmProvider | null;
  readonly now: () => Date;
  readonly stepTimeoutMs?: number;
  /** Optional hook for deterministic timeout/failure testing. */
  readonly beforeStep?: (step: WorkflowStep) => Promise<void>;
  /** Optional test hook: when true, leaves committed outbox events PENDING to simulate crash before worker drain. */
  readonly skipImmediateOutboxDrain?: boolean;
}

export type WorkflowOperationResult =
  | { ok: true; workflow: ProcurementWorkflow }
  | { ok: false; status: 400 | 404 | 409; error: string; message: string };

const STEP_META: Readonly<
  Record<WorkflowStep, { readonly phase: WorkflowStepSummary["phase"]; readonly label: string; readonly agent: string }>
> = {
  PROCUREMENT_CREATED: { phase: "PROPOSAL", label: "1. Procurement Request", agent: "Owner" },
  INTENT_GUARD: { phase: "PROPOSAL", label: "2. Requirement Extraction", agent: "IntentGuard AI" },
  TRUST_RAG: { phase: "PROPOSAL", label: "3. Authorized Evidence Retrieval", agent: "TrustRAG" },
  SOURCEX_DISCOVERY: { phase: "PROPOSAL", label: "4. Supplier Discovery", agent: "SourceX AI" },
  QUOTE_COLLECTION: { phase: "PROPOSAL", label: "5. Quotation Structuring", agent: "Procurement Agent" },
  QUOTESHIELD_VERIFY: { phase: "PROPOSAL", label: "6. Cryptographic Quote Verification", agent: "QuoteShield AI" },
  FINANCE_EVALUATE: { phase: "PROPOSAL", label: "7. Financial Policy Evaluation", agent: "Finance Agent" },
  BUDGET_RESERVE: { phase: "PROPOSAL", label: "8. Atomic Budget Reservation", agent: "BudgetGuard" },
  ACTION_TWIN_SIMULATE: { phase: "PROPOSAL", label: "9. Read-Only Action Simulation", agent: "ActionTwin AI" },
  OWNER_REVIEW: { phase: "APPROVAL", label: "10. Owner Review & Approval", agent: "Owner" },
  GATEWAY_EVALUATE: { phase: "EXECUTION", label: "11. Policy Gateway Evaluation", agent: "Policy Gateway" },
  ACTION_EXECUTE: { phase: "EXECUTION", label: "12. Authorized Execution Gate", agent: "Policy Gateway" },
  ESCROW_PREPARE: { phase: "SETTLEMENT", label: "13. Cardano Escrow Preparation", agent: "Cardano Escrow" },
  RECEIPT_GENERATE: { phase: "SETTLEMENT", label: "14. Receipt & Audit Evidence", agent: "Receipt Verifier" },
};

async function runWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number, step: WorkflowStep): Promise<T> {
  if (timeoutMs <= 0) return fn();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`STEP_TIMEOUT: ${step} exceeded ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function appendWorkflowEvent(
  db: Queryable,
  input: {
    workflowId: string;
    procurementId: string;
    ownerId: string;
    step: WorkflowStep;
    status: WorkflowEventStatus;
    attempt?: number;
    detail?: Record<string, unknown>;
    errorMessage?: string | null;
    now: Date;
  },
): Promise<void> {
  const meta = STEP_META[input.step];
  await db.query(
    `INSERT INTO procurement_workflow_events
       (workflow_id, procurement_id, owner_id, step_name, agent_name, status, attempt, detail, error_message, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
    [
      input.workflowId,
      input.procurementId,
      input.ownerId,
      input.step,
      meta.agent,
      input.status,
      input.attempt ?? 1,
      JSON.stringify(input.detail ?? {}),
      input.errorMessage ?? null,
      input.now,
    ],
  );
}

function buildStepSummaries(events: ReadonlyArray<WorkflowEvent>): WorkflowStepSummary[] {
  const latestByStep = new Map<WorkflowStep, WorkflowEvent>();
  for (const ev of events) {
    latestByStep.set(ev.step_name, ev);
  }

  return WORKFLOW_STEPS.map((step) => {
    const meta = STEP_META[step];
    const ev = latestByStep.get(step);
    let status: WorkflowStepSummary["status"] = "PENDING";
    let summary = "Pending";

    if (ev) {
      if (ev.status === "SUCCEEDED") status = "SUCCEEDED";
      else if (ev.status === "FAILED") status = "FAILED";
      else if (ev.status === "FALLBACK") status = "FALLBACK";
      else if (ev.status === "AWAITING_APPROVAL") status = "AWAITING_APPROVAL";
      else if (ev.status === "APPROVED") status = "APPROVED";
      else if (ev.status === "REJECTED") status = "REJECTED";
      else if (ev.status === "CANCELLED") status = "CANCELLED";
      else status = "PENDING";

      if (ev.error_message) {
        summary = ev.error_message;
      } else if (typeof ev.detail?.summary === "string" && ev.detail.summary.length > 0) {
        summary = ev.detail.summary;
      } else {
        summary = `${ev.status}`;
      }
    }

    return {
      step,
      phase: meta.phase,
      label: meta.label,
      agent: meta.agent,
      status,
      summary,
    };
  });
}

function toWorkflowEvent(row: Record<string, unknown>): WorkflowEvent {
  return {
    id: String(row.id),
    workflow_id: String(row.workflow_id),
    procurement_id: String(row.procurement_id),
    step_name: row.step_name as WorkflowStep,
    agent_name: String(row.agent_name),
    status: row.status as WorkflowEventStatus,
    attempt: Number(row.attempt),
    detail: (row.detail && typeof row.detail === "object" && !Array.isArray(row.detail)
      ? row.detail
      : {}) as WorkflowEvent["detail"],
    error_message: (row.error_message as string | null) ?? null,
    created_at: (row.created_at as Date).toISOString(),
  };
}

/** Pure read-only loader for an owner's procurement workflow + ordered immutable audit events. */
export async function getOwnedProcurementWorkflow(
  db: Queryable,
  ownerId: string,
  procurementId: string,
): Promise<ProcurementWorkflow | null> {
  const wfRes = await db.query(
    `SELECT id, procurement_id, status, current_step, idempotency_key,
            selected_quote_id, selected_quote_revision, selected_quote_hash,
            selected_amount_lkr::text AS selected_amount_lkr, selected_recipient,
            reservation_id, proposal_action_id, escrow_action_id, receipt_id,
            last_error, state_snapshot, created_at, updated_at
       FROM procurement_workflows
      WHERE procurement_id = $1 AND owner_id = $2`,
    [procurementId.toLowerCase(), ownerId],
  );
  const row = wfRes.rows[0];
  if (!row) return null;

  const evRes = await db.query(
    `SELECT id, workflow_id, procurement_id, step_name, agent_name, status, attempt, detail, error_message, created_at
       FROM procurement_workflow_events
      WHERE workflow_id = $1 AND owner_id = $2
      ORDER BY created_at ASC, id ASC`,
    [String(row.id), ownerId],
  );
  const events = evRes.rows.map((r) => toWorkflowEvent(r));

  return {
    id: String(row.id),
    procurement_id: String(row.procurement_id),
    status: row.status as WorkflowStatus,
    current_step: row.current_step as WorkflowStep,
    idempotency_key: (row.idempotency_key as string | null) ?? null,
    selected_quote_id: (row.selected_quote_id as string | null) ?? null,
    selected_quote_revision: row.selected_quote_revision != null ? Number(row.selected_quote_revision) : null,
    selected_quote_hash: (row.selected_quote_hash as string | null) ?? null,
    selected_amount_lkr: (row.selected_amount_lkr as string | null) ?? null,
    selected_recipient: (row.selected_recipient as string | null) ?? null,
    reservation_id: (row.reservation_id as string | null) ?? null,
    proposal_action_id: (row.proposal_action_id as string | null) ?? null,
    escrow_action_id: (row.escrow_action_id as string | null) ?? null,
    receipt_id: (row.receipt_id as string | null) ?? null,
    last_error: (row.last_error as string | null) ?? null,
    state_snapshot: (row.state_snapshot && typeof row.state_snapshot === "object" && !Array.isArray(row.state_snapshot)
      ? row.state_snapshot
      : {}) as ProcurementWorkflow["state_snapshot"],
    steps: buildStepSummaries(events),
    events,
    created_at: (row.created_at as Date).toISOString(),
    updated_at: (row.updated_at as Date).toISOString(),
  };
}

function parseProcurementIntent(description: string, budget: string, lang: "en" | "ta" | "si") {
  const qtyMatch = /\b(\d{1,6})\b/.exec(description);
  const deadlineMatch = /(\d{4}-\d{2}-\d{2})/.exec(description);
  return {
    language: lang,
    raw_description: description,
    extracted_quantity: qtyMatch ? Number.parseInt(qtyMatch[1]!, 10) : 1,
    extracted_deadline: deadlineMatch ? deadlineMatch[1]! : null,
    max_budget_lkr: budget,
    mode: "deterministic_parser",
  };
}

/**
 * Unified owner-controlled workflow state machine (`start`, `retry`, `cancel`, `approve`, `reject`).
 * Strictly enforces owner isolation, idempotency, QuoteShield verification, BudgetGuard atomic reservation,
 * ActionTwin read-only preview, and mandatory owner approval before gateway evaluation/execution.
 */
export async function executeWorkflowControl(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  request: WorkflowControlRequest,
  deps: WorkflowDeps,
): Promise<WorkflowOperationResult> {
  const procId = procurementId.toLowerCase();
  const now = deps.now();
  const timeoutMs = deps.stepTimeoutMs ?? 15_000;
  const language = request.language ?? "en";

  const procurement = await getOwnedProcurement(db, ownerId, procId);
  if (!procurement) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Procurement not found for authenticated owner." };
  }

  let existing = await getOwnedProcurementWorkflow(db, ownerId, procId);

  // Idempotent duplicate start check by idempotency_key across owner's procurements
  if (request.action === "start" && request.idempotency_key) {
    const keyRes = await db.query(
      `SELECT procurement_id FROM procurement_workflows WHERE idempotency_key = $1`,
      [request.idempotency_key],
    );
    if (keyRes.rows.length > 0 && String(keyRes.rows[0]!.procurement_id) !== procId) {
      return {
        ok: false,
        status: 409,
        error: "IDEMPOTENCY_KEY_CONFLICT",
        message: "idempotency_key is already bound to a different procurement workflow.",
      };
    }
  }

  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  // Always invoked inside an active `runInTx` transaction so `SELECT ... FOR UPDATE` locks span statements
  const ledgerSvcOn = (txDb: Queryable) =>
    createInternalBudgetLedger(async (fn) => fn(txDb as unknown as TxClient));

  const syncRunnerSession = async (
    txDb: Queryable,
    snap: Record<string, unknown> | null | undefined,
    status: string,
    stepName: string,
    message: string,
    extra: {
      supplierId?: string | null;
      quoteId?: string | null;
      reservationId?: string | null;
      actionId?: string | null;
      report?: Record<string, unknown> | null;
    } = {},
  ): Promise<void> => {
    const sessId = typeof snap?.agent_session_id === "string" ? snap.agent_session_id : null;
    const traceId = typeof snap?.agent_trace_id === "string" ? snap.agent_trace_id : null;
    if (!sessId || !traceId) return;
    await txDb
      .query(
        `UPDATE agent_execution_sessions
            SET status = $2,
                current_step = $3,
                selected_supplier_id = COALESCE($4, selected_supplier_id),
                selected_quote_id = COALESCE($5, selected_quote_id),
                reservation_id = COALESCE($6, reservation_id),
                action_id = COALESCE($7, action_id),
                execution_report = COALESCE($8::jsonb, execution_report),
                completed_at = CASE WHEN $2 = 'COMPLETED' THEN $9 ELSE completed_at END,
                cancelled_at = CASE WHEN $2 = 'CANCELLED' THEN $9 ELSE cancelled_at END,
                updated_at = $9
          WHERE id = $1 AND owner_id = $10`,
        [
          sessId,
          status,
          stepName,
          extra.supplierId ?? null,
          extra.quoteId ?? null,
          extra.reservationId ?? null,
          extra.actionId ?? null,
          extra.report ? JSON.stringify(extra.report) : null,
          now,
          ownerId,
        ],
      );
    await txDb
      .query(
        `INSERT INTO agent_execution_logs (session_id, trace_id, owner_id, step_name, level, message, detail)
         VALUES ($1, $2, $3, $4, 'AUDIT', $5, $6::jsonb)`,
        [sessId, traceId, ownerId, stepName, message, JSON.stringify(extra.report ?? {})],
      );
  };

  const releaseInternalLedger = async (
    txDb: Queryable,
    snap: Record<string, unknown> | null | undefined,
    keySuffix: string,
    reason: string,
  ) => {
    const ledgerId = typeof snap?.internal_ledger_id === "string" ? snap.internal_ledger_id : null;
    const groupId = typeof snap?.internal_ledger_group_id === "string" ? snap.internal_ledger_group_id : undefined;
    if (!ledgerId) return;
    await ledgerSvcOn(txDb).transition({
      ownerId,
      ledgerId,
      procurementId: procId,
      reservationGroupId: groupId,
      targetStage: "RELEASED",
      idempotencyKey: `wf:${procId}:ledger:${keySuffix}`,
      actor: `owner:${ownerId}`,
      reason,
    });
  };

  // Handle CANCEL (atomic transaction with FOR UPDATE row lock on procurement_workflows)
  if (request.action === "cancel") {
    let reservationToRelease: string | null = null;
    const outcome: WorkflowOperationResult = await runInTx(async (txDb) => {
      await txDb.query(
        `SELECT id FROM procurement_workflows WHERE procurement_id = $1 AND owner_id = $2 FOR UPDATE`,
        [procId, ownerId],
      );
      const locked = await getOwnedProcurementWorkflow(txDb, ownerId, procId);
      if (!locked) {
        return { ok: false, status: 404, error: "WORKFLOW_NOT_FOUND", message: "No workflow exists to cancel." };
      }
      if (locked.status === "COMPLETED" || locked.status === "SETTLEMENT_PREPARED" || locked.status === "EXECUTING") {
        return {
          ok: false,
          status: 409,
          error: "WORKFLOW_NOT_CANCELLABLE",
          message: `Cannot cancel workflow in status ${locked.status}.`,
        };
      }
      if (locked.status === "CANCELLED") {
        return { ok: true, workflow: locked };
      }
      reservationToRelease = locked.reservation_id;
      if (locked.reservation_id) {
        await enqueueBudgetReleaseOutbox(txDb, {
          eventType: "WORKFLOW_CANCELLED",
          workflowId: locked.id,
          procurementId: procId,
          ownerId,
          reservationId: locked.reservation_id,
          idempotencyKey: `wf:${procId}:outbox:cancel:${locked.reservation_id}`,
          now,
        });
      }
      await releaseInternalLedger(txDb, locked.state_snapshot, "cancel", request.reason ?? "Workflow cancelled by owner");
      await syncRunnerSession(txDb, locked.state_snapshot, "CANCELLED", "CANCELLED", request.reason ?? "Workflow cancelled by owner");
      const existingEscrowCancel = await getEscrowLifecycleByProcurement(txDb, ownerId, procId);
      if (existingEscrowCancel && existingEscrowCancel.status === "CREATED") {
        await transitionEscrowLifecycle(txDb, {
          escrowId: existingEscrowCancel.id,
          ownerId,
          targetStatus: "CANCELLED",
          actorRole: "owner",
          actorId: `owner:${ownerId}`,
          reason: request.reason ?? "Workflow cancelled by owner",
          idempotencyKey: `wf:${procId}:escrow:cancel`,
          now,
        });
      }
      await txDb.query(
        `UPDATE procurement_workflows
            SET status = 'CANCELLED', last_error = $3, updated_at = $2
          WHERE id = $1 AND owner_id = $4`,
        [locked.id, now, request.reason ?? "Cancelled by owner", ownerId],
      );
      await appendWorkflowEvent(txDb, {
        workflowId: locked.id,
        procurementId: procId,
        ownerId,
        step: locked.current_step,
        status: "CANCELLED",
        detail: { summary: request.reason ?? "Workflow cancelled by owner; any active reservation released." },
        now,
      });
      const updated = (await getOwnedProcurementWorkflow(txDb, ownerId, procId))!;
      return { ok: true, workflow: updated };
    });
    if (outcome.ok && reservationToRelease && deps.budget && !deps.skipImmediateOutboxDrain) {
      await processBudgetReleaseOutbox(
        db,
        { transaction: deps.transaction, budget: deps.budget, now: deps.now },
        { ownerId, limit: 10 },
      );
    }
    return outcome;
  }

  // Handle REJECT (Step 10 — atomic transaction with FOR UPDATE row lock on procurement_workflows)
  if (request.action === "reject") {
    let reservationToRelease: string | null = null;
    const outcome: WorkflowOperationResult = await runInTx(async (txDb) => {
      await txDb.query(
        `SELECT id FROM procurement_workflows WHERE procurement_id = $1 AND owner_id = $2 FOR UPDATE`,
        [procId, ownerId],
      );
      const locked = await getOwnedProcurementWorkflow(txDb, ownerId, procId);
      if (!locked) {
        return { ok: false, status: 404, error: "WORKFLOW_NOT_FOUND", message: "No workflow exists to reject." };
      }
      if (locked.status === "REJECTED") {
        return { ok: true, workflow: locked };
      }
      if (locked.status !== "AWAITING_OWNER_APPROVAL") {
        return {
          ok: false,
          status: 409,
          error: "INVALID_WORKFLOW_STATE",
          message: `Workflow must be AWAITING_OWNER_APPROVAL to reject (current: ${locked.status}).`,
        };
      }
      reservationToRelease = locked.reservation_id;
      if (locked.reservation_id) {
        await enqueueBudgetReleaseOutbox(txDb, {
          eventType: "WORKFLOW_REJECTED",
          workflowId: locked.id,
          procurementId: procId,
          ownerId,
          reservationId: locked.reservation_id,
          idempotencyKey: `wf:${procId}:outbox:reject:${locked.reservation_id}`,
          now,
        });
      }
      await releaseInternalLedger(txDb, locked.state_snapshot, "reject", request.reason ?? "Owner rejected proposed purchase");
      await syncRunnerSession(txDb, locked.state_snapshot, "CANCELLED", "OWNER_REJECTED", request.reason ?? "Owner rejected proposed purchase");
      await txDb.query(
        `UPDATE procurement_workflows
            SET status = 'REJECTED', current_step = 'OWNER_REVIEW', last_error = $3, updated_at = $2
          WHERE id = $1 AND owner_id = $4`,
        [locked.id, now, request.reason ?? "Rejected by owner", ownerId],
      );
      await appendWorkflowEvent(txDb, {
        workflowId: locked.id,
        procurementId: procId,
        ownerId,
        step: "OWNER_REVIEW",
        status: "REJECTED",
        detail: { summary: request.reason ?? "Owner explicitly rejected the proposed purchase; reservation released." },
        now,
      });
      const updated = (await getOwnedProcurementWorkflow(txDb, ownerId, procId))!;
      return { ok: true, workflow: updated };
    });
    if (outcome.ok && reservationToRelease && deps.budget && !deps.skipImmediateOutboxDrain) {
      await processBudgetReleaseOutbox(
        db,
        { transaction: deps.transaction, budget: deps.budget, now: deps.now },
        { ownerId, limit: 10 },
      );
    }
    return outcome;
  }

  // Handle APPROVE (Step 10 -> Steps 11-14: atomic transaction with FOR UPDATE row lock on procurement_workflows)
  if (request.action === "approve") {
    let blockedReservationToRelease: string | null = null;
    const outcome: WorkflowOperationResult = await runInTx(async (txDb) => {
      await txDb.query(
        `SELECT id FROM procurement_workflows WHERE procurement_id = $1 AND owner_id = $2 FOR UPDATE`,
        [procId, ownerId],
      );
      const locked = await getOwnedProcurementWorkflow(txDb, ownerId, procId);
      if (!locked) {
        return { ok: false, status: 404, error: "WORKFLOW_NOT_FOUND", message: "Start the workflow before approving." };
      }
      // Idempotent repeat approve once already prepared/completed
      if (locked.status === "SETTLEMENT_PREPARED" || locked.status === "COMPLETED") {
        return { ok: true, workflow: locked };
      }
      if (locked.status !== "AWAITING_OWNER_APPROVAL") {
        return {
          ok: false,
          status: 409,
          error: "INVALID_WORKFLOW_STATE",
          message: `Owner approval requires status AWAITING_OWNER_APPROVAL (current: ${locked.status}).`,
        };
      }
      if (!locked.selected_quote_id || !locked.selected_amount_lkr) {
        return {
          ok: false,
          status: 409,
          error: "MISSING_PROPOSAL_BINDING",
          message: "Workflow has no selected quotation bound for approval.",
        };
      }

      // Verify explicit owner binding assertions against persisted proposal (fail closed on ANY mismatch)
      if (request.quote_id && request.quote_id.toLowerCase() !== locked.selected_quote_id.toLowerCase()) {
        return { ok: false, status: 409, error: "QUOTE_BINDING_MISMATCH", message: "Approved quote_id does not match proposal." };
      }
      if (
        request.expected_quote_revision !== undefined &&
        request.expected_quote_revision !== locked.selected_quote_revision
      ) {
        return {
          ok: false,
          status: 409,
          error: "QUOTE_REVISION_MISMATCH",
          message: "Approved quote_revision does not match proposal.",
        };
      }
      if (
        request.expected_quote_hash !== undefined &&
        locked.selected_quote_hash !== null &&
        request.expected_quote_hash.toLowerCase() !== locked.selected_quote_hash.toLowerCase()
      ) {
        return {
          ok: false,
          status: 409,
          error: "QUOTE_HASH_MISMATCH",
          message: "Approved quote_hash does not match proposal.",
        };
      }
      if (
        request.expected_amount_lkr !== undefined &&
        toCents(request.expected_amount_lkr) !== toCents(locked.selected_amount_lkr)
      ) {
        return {
          ok: false,
          status: 409,
          error: "AMOUNT_BINDING_MISMATCH",
          message: "Approved amount_lkr does not match proposal.",
        };
      }
      if (
        request.expected_recipient !== undefined &&
        locked.selected_recipient !== null &&
        request.expected_recipient.trim() !== locked.selected_recipient.trim()
      ) {
        return {
          ok: false,
          status: 409,
          error: "RECIPIENT_BINDING_MISMATCH",
          message: "Approved recipient address does not match registered supplier payee.",
        };
      }

      // Re-verify QuoteShield authenticity, revocation, expiry & binding RIGHT BEFORE evaluation
      const qsCheck = await verifyStoredQuoteReadOnly(txDb, {
        quoteId: locked.selected_quote_id,
        procurementId: procId,
        expectedRevision: locked.selected_quote_revision ?? undefined,
        expectedQuoteHash: locked.selected_quote_hash ?? undefined,
        now,
      });
      if (qsCheck && qsCheck.result.supplier_id) {
        const svCheck = await getSupplierVerification(txDb, ownerId, qsCheck.result.supplier_id, now);
        if (svCheck && (svCheck.status === "REJECTED" || svCheck.status === "EXPIRED")) {
          blockedReservationToRelease = locked.reservation_id;
          if (locked.reservation_id) {
            await enqueueBudgetReleaseOutbox(txDb, {
              eventType: "APPROVAL_BLOCKED_COMPENSATION",
              workflowId: locked.id,
              procurementId: procId,
              ownerId,
              reservationId: locked.reservation_id,
              idempotencyKey: `wf:${procId}:outbox:sv-blocked:${locked.reservation_id}`,
              now,
            });
          }
          await releaseInternalLedger(txDb, locked.state_snapshot, "sv-blocked", `Supplier verification ${svCheck.status} at approval time`);
          await syncRunnerSession(txDb, locked.state_snapshot, "FAILED", "SUPPLIER_REVALIDATION_FAILED", `Supplier verification is ${svCheck.status}`);
          return {
            ok: false,
            status: 409,
            error: "SUPPLIER_VERIFICATION_BLOCKED",
            message: `Supplier verification is ${svCheck.status} at execution time; approval blocked and budget released.`,
          };
        }
      }
      if (!qsCheck || !qsCheck.bindingOk) {
        return {
          ok: false,
          status: 409,
          error: "QUOTESHIELD_BINDING_FAILED",
          message: "Quotation revision or hash changed since proposal; re-run workflow.",
        };
      }
      if ((qsCheck.hasSignedRevision || qsCheck.supplierHasEnrolledKey) && qsCheck.result.status !== "VERIFIED") {
        return {
          ok: false,
          status: 409,
          error: "QUOTESHIELD_VERIFICATION_FAILED",
          message: `QuoteShield re-check failed at approval (${qsCheck.result.status}: ${qsCheck.result.reason_codes.join(", ")}).`,
        };
      }

      // Record explicit Owner Approval (Step 10)
      await appendWorkflowEvent(txDb, {
        workflowId: locked.id,
        procurementId: procId,
        ownerId,
        step: "OWNER_REVIEW",
        status: "APPROVED",
        detail: {
          summary: `Owner approved quote ${locked.selected_quote_id.slice(0, 8)}… (rev #${locked.selected_quote_revision ?? 1}, LKR ${locked.selected_amount_lkr}).`,
          quote_id: locked.selected_quote_id,
          quote_revision: locked.selected_quote_revision,
          quote_hash: locked.selected_quote_hash,
          amount_lkr: locked.selected_amount_lkr,
          recipient: locked.selected_recipient,
        },
        now,
      });

      await txDb.query(
        `UPDATE procurement_workflows SET status = 'APPROVED', current_step = 'GATEWAY_EVALUATE', last_error = NULL, updated_at = $2 WHERE id = $1`,
        [locked.id, now],
      );

      // Step 11: Independent Policy Gateway Evaluation (ESCROW_LOCK -> immutable action record)
      let escrowActionId = locked.escrow_action_id;
      let escrowActionHash: string | null = null;
      try {
        await runWithTimeout(
          async () => {
            if (deps.beforeStep) await deps.beforeStep("GATEWAY_EVALUATE");
            if (!escrowActionId) {
              if (!deps.escrow) {
                throw new Error("ESCROW_CONFIG_MISSING: server escrow configuration is not set.");
              }
              const evalParams: Record<string, unknown> = {
                procurement_id: procId,
                quote_id: locked.selected_quote_id,
              };
              if (qsCheck.hasSignedRevision || qsCheck.supplierHasEnrolledKey) {
                evalParams.quote_revision = qsCheck.result.revision_number;
                evalParams.quote_hash = qsCheck.result.quote_hash;
              }
              const prepared = await prepareAction(
                txDb,
                {
                  caller: { kind: "owner", ownerId },
                  tool: "ESCROW_LOCK",
                  resource: `escrows/${procId}`,
                  integrityKey: deps.integrityKey,
                  decision: "APPROVAL_REQUIRED",
                  parameters: evalParams,
                },
                deps.escrow,
                now,
              );
              escrowActionId = await insertActionWithEvent(
                txDb,
                prepared,
                { agentId: null, tool: "ESCROW_LOCK", resource: `escrows/${procId}`, decision: "APPROVAL_REQUIRED" },
                now,
              );
              escrowActionHash = prepared.actionHash;
            }
          },
          timeoutMs,
          "GATEWAY_EVALUATE",
        );
        await appendWorkflowEvent(txDb, {
          workflowId: locked.id,
          procurementId: procId,
          ownerId,
          step: "GATEWAY_EVALUATE",
          status: "SUCCEEDED",
          detail: {
            summary: `Policy Gateway evaluated immutable ESCROW_LOCK action ${escrowActionId!.slice(0, 8)}… (APPROVAL_REQUIRED).`,
            escrow_action_id: escrowActionId,
            action_hash: escrowActionHash,
          },
          now,
        });
      } catch (err: unknown) {
        const msg = err instanceof InvalidActionRequest ? "INVALID_ACTION_REQUEST" : err instanceof Error ? err.message : String(err);
        await appendWorkflowEvent(txDb, {
          workflowId: locked.id,
          procurementId: procId,
          ownerId,
          step: "GATEWAY_EVALUATE",
          status: "FAILED",
          errorMessage: msg,
          now,
        });
        await txDb.query(
          `UPDATE procurement_workflows SET status = 'FAILED', current_step = 'GATEWAY_EVALUATE', last_error = $2, updated_at = $3 WHERE id = $1`,
          [locked.id, msg, now],
        );
        return { ok: true, workflow: (await getOwnedProcurementWorkflow(txDb, ownerId, procId))! };
      }

      // Step 12: Authorized Execution Gate (CIP-30 owner signature required for on-chain lock; server never forges)
      const summary = await settlementSummary(txDb, ownerId, procId);
      const lockSucceeded = summary.actions.some((a) => a.action_type === "ESCROW_LOCK" && a.status === "SUCCEEDED");
      await appendWorkflowEvent(txDb, {
        workflowId: locked.id,
        procurementId: procId,
        ownerId,
        step: "ACTION_EXECUTE",
        status: lockSucceeded ? "SUCCEEDED" : "AWAITING_APPROVAL",
        detail: {
          summary: lockSucceeded
            ? "ESCROW_LOCK execution confirmed on Cardano Preprod."
            : "Action queued for owner CIP-30 wallet approval & submission on Screen 2/3 (server never signs for owner).",
          escrow_action_id: escrowActionId,
        },
        now,
      });

      // Step 13: Cardano Escrow Preparation status
      const hasSettled = summary.settlements.some((s) => s.status === "CONFIRMED");
      await appendWorkflowEvent(txDb, {
        workflowId: locked.id,
        procurementId: procId,
        ownerId,
        step: "ESCROW_PREPARE",
        status: hasSettled ? "SUCCEEDED" : "FALLBACK",
        detail: {
          summary: hasSettled
            ? `Cardano Preprod escrow confirmed (${summary.settlements.length} chain transaction record(s)).`
            : `Escrow action ${String(escrowActionId ?? "").slice(0, 8)}… ready for CIP-30 approval and unsigned tx preparation via POST /api/escrows.`,
          escrow_action_id: escrowActionId,
          settlements_count: summary.settlements.length,
        },
        now,
      });

      // Step 14: Receipt & Audit Evidence status
      if (deps.beforeStep) await deps.beforeStep("RECEIPT_GENERATE");
      const finalStatus: WorkflowStatus = summary.receipt_id ? "COMPLETED" : "SETTLEMENT_PREPARED";
      await appendWorkflowEvent(txDb, {
        workflowId: locked.id,
        procurementId: procId,
        ownerId,
        step: "RECEIPT_GENERATE",
        status: summary.receipt_id ? "SUCCEEDED" : "FALLBACK",
        detail: {
          summary: summary.receipt_id
            ? `Signed receipt.v0 generated (${String(summary.receipt_id).slice(0, 8)}…) alongside separate QuoteShield evidence.`
            : "Signed receipt.v0 will be generated automatically once Cardano Preprod release/refund confirms.",
          receipt_id: summary.receipt_id,
        },
        now,
      });

      // Create persistent policy-governed Escrow Lifecycle record inside this same atomic transaction
      let escrowLifecycleId: string | null = null;
      if (deps.escrow && qsCheck?.result.supplier_id) {
        const createdEscrow = await createEscrowLifecycle(txDb, {
          ownerId,
          procurementId: procId,
          supplierId: qsCheck.result.supplier_id,
          actionId: escrowActionId,
          amountTada: deps.escrow.amountTada,
          scriptAddress: deps.escrow.scriptAddress,
          refundDeadline: new Date(now.getTime() + 72 * 60 * 60 * 1000),
          now,
        });
        if (createdEscrow.ok) {
          escrowLifecycleId = createdEscrow.escrow.id;
        }
      }

      const nextSnapshot = {
        ...locked.state_snapshot,
        escrow_action_id: escrowActionId,
        escrow_action_hash: escrowActionHash,
        escrow_lifecycle_id: escrowLifecycleId,
        escrow_lifecycle_status: escrowLifecycleId ? "CREATED" : null,
        receipt_id: summary.receipt_id,
      };

      // Transition Internal Budget Ledger: RESERVED -> APPROVED -> COMMITTED inside this same atomic transaction
      const approvedLedgerId = typeof locked.state_snapshot?.internal_ledger_id === "string" ? locked.state_snapshot.internal_ledger_id : null;
      const approvedGroupId = typeof locked.state_snapshot?.internal_ledger_group_id === "string" ? locked.state_snapshot.internal_ledger_group_id : undefined;
      if (approvedLedgerId) {
        await ledgerSvcOn(txDb).transition({
          ownerId,
          ledgerId: approvedLedgerId,
          procurementId: procId,
          reservationGroupId: approvedGroupId,
          targetStage: "APPROVED",
          idempotencyKey: `wf:${procId}:ledger:approve`,
          actor: `owner:${ownerId}`,
          reason: "Owner explicitly approved procurement workflow",
        });
        await ledgerSvcOn(txDb).transition({
          ownerId,
          ledgerId: approvedLedgerId,
          procurementId: procId,
          reservationGroupId: approvedGroupId,
          targetStage: "COMMITTED",
          idempotencyKey: `wf:${procId}:ledger:commit`,
          actor: "gateway",
          reason: "Escrow action prepared after Policy Gateway evaluation",
          externalRef: escrowActionId,
        });
      }

      await syncRunnerSession(txDb, locked.state_snapshot, "COMPLETED", "COMPLETED", "Owner approved and Policy Gateway prepared settlement", {
        actionId: escrowActionId,
        report: {
          procurement_id: procId,
          escrow_action_id: escrowActionId,
          receipt_id: summary.receipt_id,
          status: finalStatus,
        },
      });
      await txDb.query(
        `UPDATE procurement_workflows
            SET status = $2, current_step = 'RECEIPT_GENERATE',
                escrow_action_id = $3, receipt_id = $4, state_snapshot = $5::jsonb,
                last_error = NULL, updated_at = $6
          WHERE id = $1`,
        [locked.id, finalStatus, escrowActionId, summary.receipt_id, JSON.stringify(nextSnapshot), now],
      );

      return { ok: true, workflow: (await getOwnedProcurementWorkflow(txDb, ownerId, procId))! };
    });
    if (blockedReservationToRelease && deps.budget && !deps.skipImmediateOutboxDrain) {
      await processBudgetReleaseOutbox(
        db,
        { transaction: deps.transaction, budget: deps.budget, now: deps.now },
        { ownerId, limit: 10 },
      );
    }
    return outcome;
  }

  // Handle START or RETRY (Steps 1-9 -> AWAITING_OWNER_APPROVAL)
  if (request.action === "start" && existing) {
    // Idempotent duplicate start protection: if already awaiting approval or beyond, return persisted state
    if (
      existing.status === "AWAITING_OWNER_APPROVAL" ||
      existing.status === "APPROVED" ||
      existing.status === "SETTLEMENT_PREPARED" ||
      existing.status === "COMPLETED"
    ) {
      return { ok: true, workflow: existing };
    }
  }

  let workflowId: string;
  let attempt = 1;
  if (!existing) {
    const ins = await db.query(
      `INSERT INTO procurement_workflows (procurement_id, owner_id, idempotency_key, status, current_step, created_at, updated_at)
       VALUES ($1, $2, $3, 'RUNNING', 'PROCUREMENT_CREATED', $4, $4)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [procId, ownerId, request.idempotency_key ?? null, now],
    );
    if (ins.rows.length === 0) {
      const raced = await getOwnedProcurementWorkflow(db, ownerId, procId);
      if (raced) return { ok: true, workflow: raced };
      return { ok: false, status: 409, error: "WORKFLOW_ALREADY_EXISTS", message: "Workflow already started for this procurement." };
    }
    workflowId = String(ins.rows[0]!.id);
  } else {
    workflowId = existing.id;
    attempt = existing.events.length > 0 ? Math.max(...existing.events.map((e) => e.attempt)) + 1 : 2;
    await db.query(
      `UPDATE procurement_workflows
          SET status = 'RUNNING', last_error = NULL, updated_at = $2
        WHERE id = $1`,
      [workflowId, now],
    );
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: existing.current_step,
      status: "RETRIED",
      attempt,
      detail: { summary: `Owner retried workflow (attempt ${attempt}).` },
      now,
    });
  }

  const snapshot: Record<string, unknown> = existing?.state_snapshot ? { ...existing.state_snapshot } : {};
  let reservationId = existing?.reservation_id ?? null;

  // Bind a persistent Agent Execution Session + trace_id (migration 0007) to this workflow run
  if (!snapshot.agent_session_id) {
    const runnerSession = await createAgentExecutionSession(db, {
      ownerId,
      procurementId: procId,
      idempotencyKey: request.idempotency_key ? `wf:${request.idempotency_key}` : undefined,
      now,
    }).catch((err: unknown) => {
      snapshot.agent_runner = {
        status: "SESSION_CREATE_FAILED",
        error: err instanceof Error ? err.message : String(err),
      };
      return null;
    });
    if (runnerSession && runnerSession.ok) {
      snapshot.agent_session_id = runnerSession.session.id;
      snapshot.agent_trace_id = runnerSession.session.traceId;
    }
  }

  const failStep = async (step: WorkflowStep, message: string): Promise<WorkflowOperationResult> => {
    await runInTx(async (txDb) => {
      await appendWorkflowEvent(txDb, {
        workflowId,
        procurementId: procId,
        ownerId,
        step,
        status: "FAILED",
        attempt,
        errorMessage: message,
        now,
      });
      await txDb.query(
        `UPDATE procurement_workflows
            SET status = 'FAILED', current_step = $2, last_error = $3,
                reservation_id = COALESCE($4, reservation_id),
                state_snapshot = $5::jsonb, updated_at = $6
          WHERE id = $1`,
        [workflowId, step, message, reservationId, JSON.stringify(snapshot), now],
      );
      // Durable compensation (fixes VULN-1): if a BudgetGuard reservation was already created before this failure,
      // atomically enqueue an outbox release and release any internal ledger entry.
      if (reservationId) {
        await enqueueBudgetReleaseOutbox(txDb, {
          eventType: "WORKFLOW_FAILED_COMPENSATION",
          workflowId,
          procurementId: procId,
          ownerId,
          reservationId,
          idempotencyKey: `wf:${procId}:outbox:fail:${reservationId}`,
          now,
        });
      }
      await releaseInternalLedger(txDb, snapshot, `fail:${step}`, `Workflow failed at ${step}: ${message}`);
    });
    if (reservationId && deps.budget && !deps.skipImmediateOutboxDrain) {
      await processBudgetReleaseOutbox(
        db,
        { transaction: deps.transaction, budget: deps.budget, now: deps.now },
        { ownerId, limit: 10 },
      );
    }
    return { ok: true, workflow: (await getOwnedProcurementWorkflow(db, ownerId, procId))! };
  };

  try {
    // Step 1: PROCUREMENT_CREATED
    await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("PROCUREMENT_CREATED");
      },
      timeoutMs,
      "PROCUREMENT_CREATED",
    );
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "PROCUREMENT_CREATED",
      status: "SUCCEEDED",
      attempt,
      detail: { summary: `Procurement ${procId.slice(0, 8)}… verified (budget LKR ${procurement.budget}).` },
      now,
    });

    // Step 2: INTENT_GUARD
    const intent = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("INTENT_GUARD");
        return parseProcurementIntent(procurement.description, procurement.budget, language);
      },
      timeoutMs,
      "INTENT_GUARD",
    );
    snapshot.intent_guard = intent;
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "INTENT_GUARD",
      status: "SUCCEEDED",
      attempt,
      detail: {
        summary: `Extracted qty ${intent.extracted_quantity}, max budget LKR ${intent.max_budget_lkr} (${language.toUpperCase()}).`,
        ...intent,
      },
      now,
    });

    // Step 3: TRUST_RAG
    const [permissions, decisions, quotes] = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("TRUST_RAG");
        const perms = await listPermissions(db, ownerId);
        const decs = await listDecisionLog(db, ownerId, procId);
        const qs = await listQuotes(db, ownerId, procId);
        return [perms, decs, qs] as const;
      },
      timeoutMs,
      "TRUST_RAG",
    );
    const trustRagAdvisory = await runTrustRagAdvisory(db, {
      ownerId,
      procurementId: procId,
      description: procurement.description,
      budgetLkr: procurement.budget,
      quotes,
      llmProvider: deps.trustRagLlmProvider ?? null,
      now,
    });
    snapshot.trust_rag = {
      active_grants: permissions.filter((p) => p.revoked_at === null).length,
      stored_quotes: quotes.length,
      prior_policy_events: decisions.length,
      advisory: trustRagAdvisory,
    };
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "TRUST_RAG",
      status: "SUCCEEDED",
      attempt,
      detail: {
        summary: `Retrieved ${quotes.length} owner-scoped quote(s) and ${permissions.length} grant(s) via authorized read path. TrustRAG advisory ranking (${trustRagAdvisory.label}${trustRagAdvisory.label === "LIVE AI" ? "" : ", no model call"}; no proposal or ticket created): ${trustRagAdvisory.status}.`,
      },
      now,
    });

    // Step 4: SOURCEX_DISCOVERY (persisted live/cached SourceX runs + quote_data discoveries; honest fallback if none)
    const sourcexRuns = await listSourceXSearchRuns(db, ownerId, procId).catch(() => []);
    const sourcexCandidates = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("SOURCEX_DISCOVERY");
        const found: unknown[] = [];
        for (const run of sourcexRuns) {
          if (run.candidates.length > 0) found.push(...run.candidates);
        }
        for (const q of quotes) {
          const qd = q.quote_data as Record<string, unknown> | null;
          if (qd && Array.isArray(qd.sourcex_discovery)) {
            found.push(...qd.sourcex_discovery);
          }
        }
        return found;
      },
      timeoutMs,
      "SOURCEX_DISCOVERY",
    );
    const latestRunMode = sourcexRuns[0]?.source_mode ?? null;
    snapshot.sourcex = {
      candidates_count: sourcexCandidates.length,
      search_runs_count: sourcexRuns.length,
      mode:
        latestRunMode === "serper_live" || latestRunMode === "serper_cached"
          ? latestRunMode
          : sourcexCandidates.length > 0
            ? "owner_scoped_discovery"
            : "fallback_stored_quotes",
    };
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "SOURCEX_DISCOVERY",
      status: sourcexCandidates.length > 0 ? "SUCCEEDED" : "FALLBACK",
      attempt,
      detail: {
        summary:
          sourcexCandidates.length > 0
            ? `Found ${sourcexCandidates.length} owner-scoped SourceX candidate(s).`
            : "Live external SourceX provider unavailable in gateway process; continuing honestly with stored owner-scoped quotations.",
        candidates_count: sourcexCandidates.length,
      },
      now,
    });

    // Step 5: QUOTE_COLLECTION
    if (quotes.length === 0) {
      return await failStep("QUOTE_COLLECTION", "NO_QUOTES_AVAILABLE: submit at least one supplier quotation before running workflow.");
    }
    const selectedQuote = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("QUOTE_COLLECTION");
        if (request.quote_id) {
          return quotes.find((q) => q.id.toLowerCase() === request.quote_id!.toLowerCase()) ?? null;
        }
        // Pick lowest-priced quote (using BigInt cents)
        return [...quotes].sort((a, b) => {
          const diff = toCents(a.amount) - toCents(b.amount);
          return diff < 0n ? -1 : diff > 0n ? 1 : 0;
        })[0]!;
      },
      timeoutMs,
      "QUOTE_COLLECTION",
    );
    if (!selectedQuote) {
      return await failStep("QUOTE_COLLECTION", "SELECTED_QUOTE_NOT_FOUND: requested quote_id does not belong to this procurement.");
    }
    const supRes = await db.query("SELECT name, payee_address FROM suppliers WHERE id = $1", [selectedQuote.supplier_id]);
    const supplierName = String(supRes.rows[0]?.name ?? "Supplier");
    const supplierPayee = (supRes.rows[0]?.payee_address as string | null) ?? null;

    snapshot.quote_collection = {
      quotes_evaluated: quotes.length,
      selected_quote_id: selectedQuote.id,
      supplier_name: supplierName,
      amount_lkr: selectedQuote.amount,
    };
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "QUOTE_COLLECTION",
      status: "SUCCEEDED",
      attempt,
      detail: {
        summary: `Selected ${supplierName} quotation (${selectedQuote.id.slice(0, 8)}…) at LKR ${selectedQuote.amount} from ${quotes.length} quote(s).`,
      },
      now,
    });

    // Step 6: QUOTESHIELD_VERIFY
    const qsCheck = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("QUOTESHIELD_VERIFY");
        return verifyStoredQuoteReadOnly(db, { quoteId: selectedQuote.id, procurementId: procId, now });
      },
      timeoutMs,
      "QUOTESHIELD_VERIFY",
    );
    if (!qsCheck) {
      return await failStep("QUOTESHIELD_VERIFY", "QUOTESHIELD_UNAVAILABLE: could not verify selected quote.");
    }
    snapshot.quote_shield = qsCheck.result;
    const supplierVerif = await getSupplierVerification(db, ownerId, selectedQuote.supplier_id, now).catch(() => null);
    snapshot.supplier_verification_status = supplierVerif?.status ?? "UNVERIFIED";
    // Eligibility value an agent may copy (Blueprint 6.3). Source is the manual KYB review result
    // (D77), NOT a Midnight proof: Midnight is not wired into this workflow.
    snapshot.supplier_eligibility = {
      [selectedQuote.supplier_id]: {
        status: agentEligibilityFromVerification(supplierVerif?.status),
        source: "supplier_verification_service (manual KYB review, not a Midnight proof)",
      },
    };
    if (supplierVerif && supplierVerif.status === "REJECTED") {
      return await failStep(
        "QUOTESHIELD_VERIFY",
        `SUPPLIER_VERIFICATION_REJECTED: supplier ${selectedQuote.supplier_id} was rejected during KYB review.`,
      );
    }
    if ((qsCheck.hasSignedRevision || qsCheck.supplierHasEnrolledKey) && qsCheck.result.status !== "VERIFIED") {
      return await failStep(
        "QUOTESHIELD_VERIFY",
        `QUOTESHIELD_BLOCKED: ${qsCheck.result.status} (${qsCheck.result.reason_codes.join(", ")}).`,
      );
    }
    if (qsCheck.result.prompt_injection_detected) {
      return await failStep("QUOTESHIELD_VERIFY", "QUOTESHIELD_BLOCKED: QUOTE_PROMPT_INJECTION_DETECTED.");
    }
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "QUOTESHIELD_VERIFY",
      status: qsCheck.result.status === "VERIFIED" ? "SUCCEEDED" : "FALLBACK",
      attempt,
      detail: {
        summary:
          qsCheck.result.status === "VERIFIED"
            ? `QuoteShield VERIFIED Ed25519 rev #${qsCheck.result.revision_number} (${qsCheck.result.quote_hash.slice(0, 12)}…).`
            : `Legacy UNSIGNED quote rev #${qsCheck.result.revision_number} (supplier has no enrolled Ed25519 key; clean of injection).`,
        status: qsCheck.result.status,
        quote_hash: qsCheck.result.quote_hash,
      },
      now,
    });

    // Run the bound agent execution session (policy + quote checks + trace). Advisory only:
    // no budget dependency is passed (this workflow reserves budget itself in BUDGET_RESERVE),
    // and a runner failure never changes the workflow outcome. It is recorded, not swallowed.
    if (typeof snapshot.agent_session_id === "string") {
      try {
        const runnerRun = await runAgentExecutionSession(
          db,
          { integrityKey: deps.integrityKey, now: deps.now },
          snapshot.agent_session_id,
          ownerId,
        );
        const runnerSummary = runnerRun.ok
          ? {
              status: runnerRun.session.status,
              error: runnerRun.session.lastError,
              supplier_id: runnerRun.session.selectedSupplierId,
              quote_id: runnerRun.session.selectedQuoteId,
            }
          : { status: "NOT_RUN", error: `${runnerRun.error}: ${runnerRun.message}` };
        snapshot.agent_runner = runnerSummary;
        await appendWorkflowEvent(db, {
          workflowId,
          procurementId: procId,
          ownerId,
          step: "QUOTESHIELD_VERIFY",
          status: runnerSummary.status === "WAITING_FOR_APPROVAL" ? "SUCCEEDED" : "FALLBACK",
          attempt,
          detail: {
            summary: `Agent runner session ${snapshot.agent_session_id}: ${runnerSummary.status}${runnerSummary.error ? ` (${runnerSummary.error})` : ""}. Advisory; trace_id ${String(snapshot.agent_trace_id ?? "n/a")}.`,
            ...runnerSummary,
          },
          now,
        });
      } catch (err) {
        snapshot.agent_runner = { status: "ERROR", error: err instanceof Error ? err.message : String(err) };
      }
    }

    // Step 7: FINANCE_EVALUATE (exact BigInt integer-cent check)
    const budgetSummary = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("FINANCE_EVALUATE");
        if (deps.getBudget) return deps.getBudget(procId);
        return {
          procurement_id: procId,
          total_budget_lkr: procurement.budget,
          reserved_lkr: "0.00",
          committed_lkr: "0.00",
          remaining_lkr: procurement.budget,
          reservations: [],
        };
      },
      timeoutMs,
      "FINANCE_EVALUATE",
    );
    const proposedCents = toCents(selectedQuote.amount);
    const remainingCents = toCents(budgetSummary.remaining_lkr);
    const existingRes = reservationId ? budgetSummary.reservations.find((r) => r.id === reservationId && r.status === "RESERVED") : undefined;
    const effectiveAvailableCents = remainingCents + (existingRes ? toCents(existingRes.amount) : 0n);
    if (proposedCents > effectiveAvailableCents) {
      return await failStep(
        "FINANCE_EVALUATE",
        `BUDGET_EXCEEDED: proposed LKR ${selectedQuote.amount} exceeds available LKR ${budgetSummary.remaining_lkr}.`,
      );
    }
    snapshot.finance_evaluation = {
      total_budget_lkr: budgetSummary.total_budget_lkr,
      available_lkr: budgetSummary.remaining_lkr,
      proposed_lkr: selectedQuote.amount,
      within_budget: true,
    };
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "FINANCE_EVALUATE",
      status: "SUCCEEDED",
      attempt,
      detail: {
        summary: `Finance Agent approved LKR ${selectedQuote.amount} within LKR ${budgetSummary.total_budget_lkr} simulated budget.`,
      },
      now,
    });

    // Step 8: BUDGET_RESERVE (atomic idempotent reservation via BudgetGuard)
    // D81: reserve only under an active grant that carries budget:reserve (Blueprint 6.3). The old fallback to any
    // active grant let a grant without that scope reserve budget. Prefer the Finance Agent's own grant.
    const { grant: reserveAgent, identity: reserveIdentity } = selectReserveGrant(permissions);
    if (deps.budget && !reserveAgent) {
      return await failStep("BUDGET_RESERVE", "BUDGET_RESERVE_DENIED: NO_ACTIVE_GRANT_WITH_BUDGET_RESERVE_SCOPE");
    }
    const resIdemKey = `wf:${procId}:${selectedQuote.id}:${selectedQuote.amount}`;
    let reserveStatus: WorkflowEventStatus = "FALLBACK";
    let reserveSummary = "BudgetGuard not injected in this environment; continuing with read-only capacity check.";
    if (deps.budget && reserveAgent) {
      const reserveRes = await runWithTimeout(
        async () => {
          if (deps.beforeStep) await deps.beforeStep("BUDGET_RESERVE");
          return deps.budget!.reserve(procId, reserveAgent.agent_id, selectedQuote.amount, resIdemKey);
        },
        timeoutMs,
        "BUDGET_RESERVE",
      );
      if (!reserveRes.ok) {
        return await failStep("BUDGET_RESERVE", `BUDGET_RESERVE_DENIED: ${reserveRes.code}${reserveRes.limit ? ` (${reserveRes.limit.source} ${reserveRes.limit.kind})` : ""}`);
      }
      reservationId = reserveRes.reservation.id;
      reserveStatus = "SUCCEEDED";
      reserveSummary = `Atomically reserved LKR ${selectedQuote.amount} (reservation ${reservationId.slice(0, 8)}…, idempotent).`;
    }
    snapshot.budget_reservation = {
      reservation_id: reservationId,
      idempotency_key: resIdemKey,
      reserved_by_agent_id: reserveAgent?.agent_id ?? null,
      reserve_identity: reserveIdentity,
    };

    // Record corresponding Internal Budget Ledger reservation inside a real PostgreSQL transaction
    await runInTx(async (txDb) => {
      const ledger = await ledgerSvcOn(txDb).createLedger({
        ownerId,
        department: "Procurement",
        projectCode: procId,
        totalBudgetLkr: budgetSummary.total_budget_lkr,
        approvalThresholdLkr: "0.00",
      });
      const ledRes = await ledgerSvcOn(txDb).reserve({
        ownerId,
        ledgerId: ledger.id,
        procurementId: procId,
        amountLkr: selectedQuote.amount,
        idempotencyKey: `wf:${procId}:ledger:reserve`,
        actor: reserveAgent ? `agent:${reserveAgent.agent_id}` : "workflow",
        reason: `Workflow reservation for quote ${selectedQuote.id}`,
      });
      if (ledRes.ok) {
        snapshot.internal_ledger_id = ledger.id;
        snapshot.internal_ledger_group_id = ledRes.entry.reservationGroupId;
      }
    });
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "BUDGET_RESERVE",
      status: reserveStatus,
      attempt,
      detail: {
        summary: `${reserveSummary}${reserveIdentity === "other_grant_holder" ? " Reserved under another agent's budget:reserve grant, not the Finance Agent's own (prototype)." : ""}`,
        reservation_id: reservationId,
        reserve_identity: reserveIdentity,
      },
      now,
    });

    // Step 9: ACTION_TWIN_SIMULATE (pure read-only preview)
    const ownerWallet = await getOwnerWallet(db, ownerId);
    const simActionType = ownerWallet !== null ? "ESCROW_LOCK" : "PROPOSE_PURCHASE";
    const sim = await runWithTimeout(
      async () => {
        if (deps.beforeStep) await deps.beforeStep("ACTION_TWIN_SIMULATE");
        return simulateAction(
          db,
          ownerId,
          {
            procurement_id: procId,
            action_type: simActionType,
            quote_id: selectedQuote.id,
            language,
          },
          {
            integrityKey: deps.integrityKey,
            escrow: deps.escrow,
            explainer: deps.actionTwinExplainer,
            now: deps.now,
          },
        );
      },
      timeoutMs,
      "ACTION_TWIN_SIMULATE",
    );
    if (!sim.ok) {
      return await failStep("ACTION_TWIN_SIMULATE", `ACTION_TWIN_ERROR: ${sim.error}`);
    }
    snapshot.action_twin = sim.result;
    if (sim.result.simulation_outcome === "WOULD_DENY") {
      return await failStep(
        "ACTION_TWIN_SIMULATE",
        `ACTION_TWIN_WOULD_DENY: ${sim.result.reason_codes.join(", ")}`,
      );
    }
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "ACTION_TWIN_SIMULATE",
      status: "SUCCEEDED",
      attempt,
      detail: {
        summary: `ActionTwin preview: ${sim.result.simulation_outcome} (120s TTL, 0 side effects).`,
        simulation_outcome: sim.result.simulation_outcome,
        snapshot_fingerprint: sim.result.snapshot_fingerprint,
      },
      now,
    });

    // Step 10: Pause strictly at AWAITING_OWNER_APPROVAL (agents can NEVER self-approve)
    await appendWorkflowEvent(db, {
      workflowId,
      procurementId: procId,
      ownerId,
      step: "OWNER_REVIEW",
      status: "AWAITING_APPROVAL",
      attempt,
      detail: {
        summary: `Awaiting explicit owner approval for ${supplierName} (LKR ${selectedQuote.amount}, rev #${qsCheck.result.revision_number}).`,
        quote_id: selectedQuote.id,
        quote_revision: qsCheck.result.revision_number,
        quote_hash: qsCheck.result.quote_hash,
        amount_lkr: selectedQuote.amount,
        recipient: supplierPayee,
      },
      now,
    });

    await runInTx(async (txDb) => {
      await txDb.query(
        `UPDATE procurement_workflows
            SET status = 'AWAITING_OWNER_APPROVAL',
                current_step = 'OWNER_REVIEW',
                selected_quote_id = $2,
                selected_quote_revision = $3,
                selected_quote_hash = $4,
                selected_amount_lkr = $5::numeric,
                selected_recipient = $6,
                reservation_id = $7,
                state_snapshot = $8::jsonb,
                last_error = NULL,
                updated_at = $9
          WHERE id = $1`,
        [
          workflowId,
          selectedQuote.id,
          qsCheck.result.revision_number,
          qsCheck.result.quote_hash,
          selectedQuote.amount,
          supplierPayee,
          reservationId,
          JSON.stringify(snapshot),
          now,
        ],
      );

      await syncRunnerSession(
        txDb,
        snapshot,
        "WAITING_FOR_APPROVAL",
        "WAITING_FOR_APPROVAL",
        `Proposal ready for ${supplierName} (LKR ${selectedQuote.amount}); paused awaiting explicit owner approval.`,
        {
          supplierId: selectedQuote.supplier_id,
          quoteId: selectedQuote.id,
          reservationId,
        },
      );
    });

    return { ok: true, workflow: (await getOwnedProcurementWorkflow(db, ownerId, procId))! };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const failedStep =
      msg.includes("STEP_TIMEOUT:")
        ? ((msg.split("STEP_TIMEOUT:")[1]?.trim().split(" ")[0] as WorkflowStep | undefined) ?? "PROCUREMENT_CREATED")
        : "PROCUREMENT_CREATED";
    return await failStep(failedStep, msg);
  }
}
