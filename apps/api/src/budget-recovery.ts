// PR #209 — Durable Workflow Budget Reservation Recovery Outbox & Reconciliation Service
// Guarantees at-least-once delivery + idempotency + crash recovery for BudgetGuard reservation releases:
//   1. `enqueueBudgetReleaseOutbox(txDb, ...)` runs INSIDE the caller's PostgreSQL workflow transaction.
//   2. `processBudgetReleaseOutbox(db, deps, ...)` uses 2-phase claim (`FOR UPDATE SKIP LOCKED` + lease) ->
//      external `BudgetGuard.release()` outside DB locks -> finalize (`COMPLETED`, `PENDING` backoff, or `DEAD_LETTER`).
//      No nested PostgreSQL pool transactions; never marks complete before external release is confirmed.
//   3. `reconcileBudgetReservations(db, deps, ...)` is strictly owner-scoped, detects all 6 cross-system
//      inconsistency classes, auto-enqueues only provably safe terminal/failed workflow releases, and
//      escalates ambiguous states for human review.

import { idSchema } from "@seyvixa/shared";
import type { BudgetGuard } from "@seyvixa/budget";
import type { Queryable } from "./agent-auth.ts";
import type { ExecuteTransaction } from "./execute.ts";

export type BudgetReleaseEventType =
  | "WORKFLOW_CANCELLED"
  | "WORKFLOW_REJECTED"
  | "WORKFLOW_FAILED_COMPENSATION"
  | "APPROVAL_BLOCKED_COMPENSATION"
  | "RECONCILIATION_RELEASE";

export type BudgetReleaseOutboxStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "DEAD_LETTER";

export interface BudgetReleaseOutboxRecord {
  readonly id: string;
  readonly eventType: BudgetReleaseEventType;
  readonly workflowId: string | null;
  readonly procurementId: string;
  readonly ownerId: string;
  readonly reservationId: string;
  readonly idempotencyKey: string;
  readonly status: BudgetReleaseOutboxStatus;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly nextAttemptAt: string;
  readonly leaseExpiresAt: string | null;
  readonly lastError: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly processedAt: string | null;
}

export interface BudgetRecoveryWorkerDeps {
  readonly transaction?: ExecuteTransaction;
  readonly budget?: BudgetGuard;
  readonly now: () => Date;
  readonly baseBackoffMs?: number;
  readonly leaseMs?: number;
  /** Optional test hook invoked AFTER external release succeeds and BEFORE outbox row is marked COMPLETED. */
  readonly afterExternalRelease?: (event: BudgetReleaseOutboxRecord) => Promise<void>;
}

export interface OutboxProcessSummary {
  readonly claimed: number;
  readonly completed: number;
  readonly retried: number;
  readonly deadLettered: number;
}

export type ReconciliationIssueKind =
  | "ACTIVE_RESERVATION_ON_TERMINAL_WORKFLOW"
  | "ACTIVE_RESERVATION_ON_FAILED_WORKFLOW"
  | "MISSING_INTERNAL_LEDGER_ENTRY"
  | "COMPLETED_OUTBOX_WITH_ACTIVE_RESERVATION"
  | "DEAD_LETTER_OUTBOX_RELEASE"
  | "EXTERNAL_INTERNAL_LEDGER_MISMATCH";

export interface ReconciliationFinding {
  readonly kind: ReconciliationIssueKind;
  readonly procurementId: string;
  readonly workflowId: string | null;
  readonly reservationId: string;
  readonly outboxId: string | null;
  readonly actionTaken: "ENQUEUED_SAFE_RELEASE" | "ESCALATED_HUMAN_REVIEW" | "REPORTED_ONLY";
  readonly detail: string;
}

function toIso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function toIsoOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : toIso(v);
}

function mapOutboxRow(r: Record<string, unknown>): BudgetReleaseOutboxRecord {
  return {
    id: String(r.id),
    eventType: String(r.event_type) as BudgetReleaseEventType,
    workflowId: r.workflow_id ? String(r.workflow_id) : null,
    procurementId: String(r.procurement_id),
    ownerId: String(r.owner_id),
    reservationId: String(r.reservation_id),
    idempotencyKey: String(r.idempotency_key),
    status: String(r.status) as BudgetReleaseOutboxStatus,
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    nextAttemptAt: toIso(r.next_attempt_at),
    leaseExpiresAt: toIsoOrNull(r.lease_expires_at),
    lastError: r.last_error ? String(r.last_error) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
    processedAt: toIsoOrNull(r.processed_at),
  };
}

async function appendOutboxAudit(
  db: Queryable,
  input: {
    readonly outboxId: string;
    readonly ownerId: string;
    readonly procurementId: string;
    readonly reservationId: string;
    readonly action: "ENQUEUED" | "CLAIMED" | "COMPLETED" | "RETRY_SCHEDULED" | "DEAD_LETTERED" | "RECONCILED";
    readonly attempt: number;
    readonly detail?: Record<string, unknown>;
    readonly now: Date;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO budget_release_outbox_audit
       (outbox_id, owner_id, procurement_id, reservation_id, action, attempt, detail, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [
      input.outboxId,
      input.ownerId,
      input.procurementId,
      input.reservationId,
      input.action,
      input.attempt,
      JSON.stringify(input.detail ?? {}),
      input.now,
    ],
  );
}

/**
 * Enqueues a durable budget-release outbox record INSIDE the caller's PostgreSQL transaction.
 * Idempotent on both `idempotency_key` and active `reservation_id` (no duplicate active release events).
 */
export async function enqueueBudgetReleaseOutbox(
  txDb: Queryable,
  input: {
    readonly eventType: BudgetReleaseEventType;
    readonly workflowId: string | null;
    readonly procurementId: string;
    readonly ownerId: string;
    readonly reservationId: string;
    readonly idempotencyKey: string;
    readonly maxAttempts?: number;
    readonly now?: Date;
  },
): Promise<{ readonly outbox: BudgetReleaseOutboxRecord; readonly repeated: boolean }> {
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const procurementId = idSchema.parse(input.procurementId).toLowerCase();
  const reservationId = idSchema.parse(input.reservationId).toLowerCase();
  const workflowId = input.workflowId ? idSchema.parse(input.workflowId).toLowerCase() : null;
  const key = input.idempotencyKey.trim();
  const maxAttempts = input.maxAttempts ?? 5;
  const now = input.now ?? new Date();

  const ins = await txDb.query(
    `INSERT INTO budget_release_outbox
       (event_type, workflow_id, procurement_id, owner_id, reservation_id, idempotency_key,
        status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', 0, $7, $8, $8, $8)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [input.eventType, workflowId, procurementId, ownerId, reservationId, key, maxAttempts, now],
  );

  if (ins.rows.length === 1) {
    const outbox = mapOutboxRow(ins.rows[0]!);
    await appendOutboxAudit(txDb, {
      outboxId: outbox.id,
      ownerId,
      procurementId,
      reservationId,
      action: "ENQUEUED",
      attempt: 0,
      detail: { event_type: input.eventType, idempotency_key: key },
      now,
    });
    return { outbox, repeated: false };
  }

  // Already enqueued by idempotency_key or active reservation_id — verify owner isolation before returning
  const existing = await txDb.query(
    `SELECT * FROM budget_release_outbox
      WHERE owner_id = $1 AND (idempotency_key = $2 OR (reservation_id = $3 AND status IN ('PENDING', 'PROCESSING')))
      ORDER BY created_at DESC
      LIMIT 1`,
    [ownerId, key, reservationId],
  );
  if (existing.rows.length !== 1) {
    throw new Error("BUDGET_RELEASE_OUTBOX_CONFLICT: idempotency_key belongs to another owner");
  }
  return { outbox: mapOutboxRow(existing.rows[0]!), repeated: true };
}

/**
 * Processes due PENDING outbox events and lease-expired PROCESSING events (worker crash recovery).
 * Uses two-phase DB transactions so no PostgreSQL row lock is held across external BudgetGuard calls
 * and no nested pool transactions occur.
 */
export async function processBudgetReleaseOutbox(
  db: Queryable,
  deps: BudgetRecoveryWorkerDeps,
  options: { readonly limit?: number; readonly ownerId?: string } = {},
): Promise<OutboxProcessSummary> {
  if (!deps.budget) {
    return { claimed: 0, completed: 0, retried: 0, deadLettered: 0 };
  }

  const limit = options.limit ?? 10;
  const leaseMs = deps.leaseMs ?? 30_000;
  const baseBackoffMs = deps.baseBackoffMs ?? 2_000;
  const now = deps.now();
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);
  const filterOwner = options.ownerId ? idSchema.parse(options.ownerId).toLowerCase() : null;

  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  // Phase A: Claim due PENDING or lease-expired PROCESSING rows atomically using FOR UPDATE SKIP LOCKED
  const claimed = await runInTx(async (txDb) => {
    const res = filterOwner
      ? await txDb.query(
          `SELECT * FROM budget_release_outbox
            WHERE owner_id = $1
              AND ((status = 'PENDING' AND next_attempt_at <= $2)
                   OR (status = 'PROCESSING' AND lease_expires_at IS NOT NULL AND lease_expires_at <= $2))
            ORDER BY created_at ASC
            LIMIT $3
            FOR UPDATE SKIP LOCKED`,
          [filterOwner, now, limit],
        )
      : await txDb.query(
          `SELECT * FROM budget_release_outbox
            WHERE (status = 'PENDING' AND next_attempt_at <= $1)
               OR (status = 'PROCESSING' AND lease_expires_at IS NOT NULL AND lease_expires_at <= $1)
            ORDER BY created_at ASC
            LIMIT $2
            FOR UPDATE SKIP LOCKED`,
          [now, limit],
        );

    const rows: BudgetReleaseOutboxRecord[] = [];
    for (const raw of res.rows) {
      const upd = await txDb.query(
        `UPDATE budget_release_outbox
            SET status = 'PROCESSING',
                attempts = attempts + 1,
                lease_expires_at = $2,
                updated_at = $3
          WHERE id = $1
          RETURNING *`,
        [raw.id, leaseExpiresAt, now],
      );
      const item = mapOutboxRow(upd.rows[0]!);
      await appendOutboxAudit(txDb, {
        outboxId: item.id,
        ownerId: item.ownerId,
        procurementId: item.procurementId,
        reservationId: item.reservationId,
        action: "CLAIMED",
        attempt: item.attempts,
        detail: { lease_expires_at: leaseExpiresAt.toISOString() },
        now,
      });
      rows.push(item);
    }
    return rows;
  });

  let completed = 0;
  let retried = 0;
  let deadLettered = 0;

  // Phase B & C: Execute idempotent BudgetGuard.release() outside DB locks, then finalize in a short tx
  for (const item of claimed) {
    const finishNow = deps.now();
    try {
      const rel = await deps.budget.release(item.reservationId);
      if (!rel.ok && rel.code !== "RESERVATION_MISSING") {
        throw new Error(`BUDGET_GUARD_RELEASE_FAILED:${rel.code}`);
      }
      // Test hook to simulate worker crash AFTER external release succeeded and BEFORE outbox marks COMPLETED
      if (deps.afterExternalRelease) {
        await deps.afterExternalRelease(item);
      }
      await runInTx(async (txDb) => {
        await txDb.query(
          `UPDATE budget_release_outbox
              SET status = 'COMPLETED',
                  lease_expires_at = NULL,
                  last_error = NULL,
                  processed_at = $2,
                  updated_at = $2
            WHERE id = $1 AND status = 'PROCESSING'`,
          [item.id, finishNow],
        );
        await appendOutboxAudit(txDb, {
          outboxId: item.id,
          ownerId: item.ownerId,
          procurementId: item.procurementId,
          reservationId: item.reservationId,
          action: "COMPLETED",
          attempt: item.attempts,
          detail: { budget_guard_result: rel.ok ? "RELEASED" : rel.code },
          now: finishNow,
        });
      });
      completed++;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const exhausted = item.attempts >= item.maxAttempts;
      const backoffMs = baseBackoffMs * Math.pow(2, Math.max(0, item.attempts - 1));
      const nextAttemptAt = new Date(finishNow.getTime() + backoffMs);

      await runInTx(async (txDb) => {
        await txDb.query(
          `UPDATE budget_release_outbox
              SET status = $2,
                  lease_expires_at = NULL,
                  next_attempt_at = $3,
                  last_error = $4,
                  updated_at = $5
            WHERE id = $1 AND status = 'PROCESSING'`,
          [item.id, exhausted ? "DEAD_LETTER" : "PENDING", nextAttemptAt, msg, finishNow],
        );
        await appendOutboxAudit(txDb, {
          outboxId: item.id,
          ownerId: item.ownerId,
          procurementId: item.procurementId,
          reservationId: item.reservationId,
          action: exhausted ? "DEAD_LETTERED" : "RETRY_SCHEDULED",
          attempt: item.attempts,
          detail: { error: msg, next_attempt_at: exhausted ? null : nextAttemptAt.toISOString() },
          now: finishNow,
        });
      });
      if (exhausted) deadLettered++;
      else retried++;
    }
  }

  return { claimed: claimed.length, completed, retried, deadLettered };
}

/**
 * Owner-scoped reservation reconciliation.
 * Detects cross-system inconsistencies between `budget_reservations`, `procurement_workflows`,
 * `budget_ledger_entries`, and `budget_release_outbox`.
 * Only auto-enqueues provably safe releases (active reservation on CANCELLED/REJECTED/FAILED workflow);
 * ambiguous or dead-lettered states are NEVER blindly released and are escalated for human review.
 */
export async function reconcileBudgetReservations(
  db: Queryable,
  deps: { readonly transaction?: ExecuteTransaction; readonly now: () => Date },
  input: { readonly ownerId: string; readonly autoEnqueueSafeRepairs?: boolean },
): Promise<{ readonly ownerId: string; readonly findings: readonly ReconciliationFinding[] }> {
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const autoRepair = input.autoEnqueueSafeRepairs ?? false;
  const now = deps.now();
  const findings: ReconciliationFinding[] = [];

  const runInTx = <T>(fn: (txDb: Queryable) => Promise<T>): Promise<T> =>
    deps.transaction ? deps.transaction(fn) : fn(db);

  // 1 & 2. Active BudgetGuard reservations attached to terminal (CANCELLED/REJECTED) or FAILED workflows
  const orphanedRes = await db.query(
    `SELECT r.id AS reservation_id, r.procurement_id, w.id AS workflow_id, w.status AS workflow_status
       FROM budget_reservations r
       JOIN procurements p ON p.id = r.procurement_id
       JOIN procurement_workflows w ON w.procurement_id = r.procurement_id AND w.owner_id = p.owner_id
      WHERE p.owner_id = $1
        AND r.status = 'RESERVED'
        AND w.status IN ('CANCELLED', 'REJECTED', 'FAILED')`,
    [ownerId],
  );
  for (const row of orphanedRes.rows) {
    const resId = String(row.reservation_id);
    const procId = String(row.procurement_id);
    const wfId = String(row.workflow_id);
    const wfStatus = String(row.workflow_status);
    const kind: ReconciliationIssueKind =
      wfStatus === "FAILED" ? "ACTIVE_RESERVATION_ON_FAILED_WORKFLOW" : "ACTIVE_RESERVATION_ON_TERMINAL_WORKFLOW";

    let actionTaken: ReconciliationFinding["actionTaken"] = "REPORTED_ONLY";
    let outboxId: string | null = null;
    if (autoRepair) {
      const enq = await runInTx((txDb) =>
        enqueueBudgetReleaseOutbox(txDb, {
          eventType: "RECONCILIATION_RELEASE",
          workflowId: wfId,
          procurementId: procId,
          ownerId,
          reservationId: resId,
          idempotencyKey: `reconcile:${resId}:${wfStatus}`,
          now,
        }),
      );
      outboxId = enq.outbox.id;
      actionTaken = "ENQUEUED_SAFE_RELEASE";
    }
    findings.push({
      kind,
      procurementId: procId,
      workflowId: wfId,
      reservationId: resId,
      outboxId,
      actionTaken,
      detail: `Active BudgetGuard reservation ${resId} found on ${wfStatus} workflow ${wfId}.`,
    });
  }

  // 3. Active reservations on non-terminal workflows missing internal ledger entries (ambiguous -> escalate)
  const missingLedger = await db.query(
    `SELECT r.id AS reservation_id, r.procurement_id, w.id AS workflow_id
       FROM budget_reservations r
       JOIN procurements p ON p.id = r.procurement_id
       LEFT JOIN procurement_workflows w ON w.procurement_id = r.procurement_id AND w.owner_id = p.owner_id
      WHERE p.owner_id = $1
        AND r.status = 'RESERVED'
        AND (w.status IS NULL OR w.status NOT IN ('CANCELLED', 'REJECTED', 'FAILED'))
        AND NOT EXISTS (
          SELECT 1 FROM budget_ledger_entries l
           WHERE l.procurement_id = r.procurement_id AND l.owner_id = p.owner_id
        )`,
    [ownerId],
  );
  for (const row of missingLedger.rows) {
    findings.push({
      kind: "MISSING_INTERNAL_LEDGER_ENTRY",
      procurementId: String(row.procurement_id),
      workflowId: row.workflow_id ? String(row.workflow_id) : null,
      reservationId: String(row.reservation_id),
      outboxId: null,
      actionTaken: "ESCALATED_HUMAN_REVIEW",
      detail: "Active BudgetGuard reservation has no corresponding internal budget_ledger_entries record; escalated without auto-release.",
    });
  }

  // 4. Outbox marked COMPLETED while BudgetGuard reservation is still RESERVED (escalate)
  const ghostCompleted = await db.query(
    `SELECT o.id AS outbox_id, o.workflow_id, o.procurement_id, o.reservation_id
       FROM budget_release_outbox o
       JOIN budget_reservations r ON r.id = o.reservation_id
      WHERE o.owner_id = $1
        AND o.status = 'COMPLETED'
        AND r.status = 'RESERVED'`,
    [ownerId],
  );
  for (const row of ghostCompleted.rows) {
    findings.push({
      kind: "COMPLETED_OUTBOX_WITH_ACTIVE_RESERVATION",
      procurementId: String(row.procurement_id),
      workflowId: row.workflow_id ? String(row.workflow_id) : null,
      reservationId: String(row.reservation_id),
      outboxId: String(row.outbox_id),
      actionTaken: "ESCALATED_HUMAN_REVIEW",
      detail: "Outbox release marked COMPLETED but BudgetGuard reservation remains RESERVED; requires human investigation.",
    });
  }

  // 5. Dead-lettered outbox release operations exceeding retry limits (escalate)
  const deadLetters = await db.query(
    `SELECT id AS outbox_id, workflow_id, procurement_id, reservation_id, attempts, last_error
       FROM budget_release_outbox
      WHERE owner_id = $1 AND status = 'DEAD_LETTER'`,
    [ownerId],
  );
  for (const row of deadLetters.rows) {
    findings.push({
      kind: "DEAD_LETTER_OUTBOX_RELEASE",
      procurementId: String(row.procurement_id),
      workflowId: row.workflow_id ? String(row.workflow_id) : null,
      reservationId: String(row.reservation_id),
      outboxId: String(row.outbox_id),
      actionTaken: "ESCALATED_HUMAN_REVIEW",
      detail: `Outbox release exhausted ${String(row.attempts)} attempts: ${String(row.last_error ?? "unknown error")}`,
    });
  }

  // 6. Mismatches between external BudgetGuard status and latest internal ledger stage (escalate)
  const mismatches = await db.query(
    `SELECT r.id AS reservation_id, r.procurement_id, r.status AS external_status, latest.lifecycle_stage AS internal_stage
       FROM budget_reservations r
       JOIN procurements p ON p.id = r.procurement_id
       JOIN LATERAL (
         SELECT lifecycle_stage
           FROM budget_ledger_entries l
          WHERE l.procurement_id = r.procurement_id AND l.owner_id = p.owner_id
          ORDER BY l.created_at DESC,
                   CASE l.lifecycle_stage
                     WHEN 'RESERVED' THEN 1
                     WHEN 'APPROVED' THEN 2
                     WHEN 'COMMITTED' THEN 3
                     WHEN 'SETTLED' THEN 4
                     WHEN 'RELEASED' THEN 5
                     ELSE 0
                   END DESC,
                   l.id DESC
          LIMIT 1
       ) latest ON true
      WHERE p.owner_id = $1
        AND ((r.status = 'RESERVED' AND latest.lifecycle_stage IN ('RELEASED', 'SETTLED'))
             OR (r.status = 'RELEASED' AND latest.lifecycle_stage IN ('RESERVED', 'APPROVED', 'COMMITTED')))`,
    [ownerId],
  );
  for (const row of mismatches.rows) {
    findings.push({
      kind: "EXTERNAL_INTERNAL_LEDGER_MISMATCH",
      procurementId: String(row.procurement_id),
      workflowId: null,
      reservationId: String(row.reservation_id),
      outboxId: null,
      actionTaken: "ESCALATED_HUMAN_REVIEW",
      detail: `BudgetGuard status (${String(row.external_status)}) mismatches internal ledger stage (${String(row.internal_stage)}); escalated for human review.`,
    });
  }

  return { ownerId, findings };
}

export async function listOwnerBudgetReleaseOutbox(
  db: Queryable,
  ownerId: string,
): Promise<BudgetReleaseOutboxRecord[]> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const res = await db.query(
    `SELECT * FROM budget_release_outbox WHERE owner_id = $1 ORDER BY created_at DESC`,
    [cleanOwner],
  );
  return res.rows.map(mapOutboxRow);
}
