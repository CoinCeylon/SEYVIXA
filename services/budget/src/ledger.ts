// Phase 4 — Persistent Internal Budget Enforcement Ledger
// Implements department/project-level budget accounting with atomic PostgreSQL row locks,
// idempotent reservations, approval thresholds, and append-only immutable ledger entries.
// Lifecycle: AVAILABLE -> RESERVED -> APPROVED -> COMMITTED -> SETTLED (or RELEASED on reject/cancel).
// Clearly labelled INTERNAL_LEDGER (not an external bank-connected system).

import { randomUUID } from "node:crypto";
import { idSchema, positiveLkrAmountSchema } from "@seyvixa/shared";
import type { Transaction, TxClient } from "./guard.ts";

export type LedgerLifecycleStage =
  | "AVAILABLE"
  | "RESERVED"
  | "APPROVED"
  | "COMMITTED"
  | "SETTLED"
  | "RELEASED";

export interface InternalBudgetLedgerRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly department: string;
  readonly projectCode: string;
  readonly currency: string;
  readonly totalBudgetLkr: string;
  readonly approvalThresholdLkr: string;
  readonly ledgerKind: "INTERNAL_LEDGER";
  readonly ledgerLabel: "Internal Ledger";
  readonly createdAt: string;
}

export interface BudgetLedgerEntryRecord {
  readonly id: string;
  readonly ledgerId: string;
  readonly procurementId: string | null;
  readonly reservationGroupId: string;
  readonly lifecycleStage: LedgerLifecycleStage;
  readonly amountLkr: string;
  readonly idempotencyKey: string;
  readonly actor: string;
  readonly reason: string;
  readonly externalRef: string | null;
  readonly createdAt: string;
}

export interface LedgerBalanceSummary {
  readonly ledger: InternalBudgetLedgerRecord;
  readonly reservedLkr: string;
  readonly approvedLkr: string;
  readonly committedLkr: string;
  readonly settledLkr: string;
  readonly availableLkr: string;
  readonly entries: readonly BudgetLedgerEntryRecord[];
}

export type LedgerReserveResult =
  | {
      readonly ok: true;
      readonly entry: BudgetLedgerEntryRecord;
      readonly repeated: boolean;
      readonly requiresApproval: boolean;
      readonly availableAfterLkr: string;
    }
  | {
      readonly ok: false;
      readonly code: "BUDGET_EXCEEDED" | "LEDGER_NOT_FOUND" | "RESERVATION_ALREADY_EXISTS";
      readonly message: string;
    };

export type LedgerTransitionResult =
  | { readonly ok: true; readonly entry: BudgetLedgerEntryRecord; readonly repeated: boolean }
  | { readonly ok: false; readonly code: "LEDGER_NOT_FOUND" | "INVALID_TRANSITION"; readonly message: string };

export class BudgetLedgerError extends Error {}

function toCents(amount: string): bigint {
  const [whole = "0", frac = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0").slice(0, 2));
}

function fromCents(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

function toIso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapLedger(row: Record<string, unknown>): InternalBudgetLedgerRecord {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    department: String(row.department),
    projectCode: String(row.project_code),
    currency: String(row.currency ?? "LKR"),
    totalBudgetLkr: String(row.total_budget_lkr),
    approvalThresholdLkr: String(row.approval_threshold_lkr),
    ledgerKind: "INTERNAL_LEDGER",
    ledgerLabel: "Internal Ledger",
    createdAt: toIso(row.created_at),
  };
}

function mapEntry(row: Record<string, unknown>): BudgetLedgerEntryRecord {
  const id = String(row.id);
  return {
    id,
    ledgerId: String(row.ledger_id),
    procurementId: row.procurement_id ? String(row.procurement_id) : null,
    reservationGroupId: row.reservation_group_id ? String(row.reservation_group_id) : id,
    lifecycleStage: row.lifecycle_stage as LedgerLifecycleStage,
    amountLkr: String(row.amount_lkr),
    idempotencyKey: String(row.idempotency_key),
    actor: String(row.actor),
    reason: String(row.reason),
    externalRef: row.external_ref ? String(row.external_ref) : null,
    createdAt: toIso(row.created_at),
  };
}

const VALID_NEXT_STAGES: Readonly<Record<LedgerLifecycleStage, readonly LedgerLifecycleStage[]>> = {
  AVAILABLE: ["RESERVED"],
  RESERVED: ["APPROVED", "RELEASED"],
  APPROVED: ["COMMITTED", "RELEASED"],
  COMMITTED: ["SETTLED"],
  SETTLED: [],
  RELEASED: [],
};

async function computeBalances(
  db: TxClient,
  ledger: InternalBudgetLedgerRecord,
): Promise<{
  reservedCents: bigint;
  approvedCents: bigint;
  committedCents: bigint;
  settledCents: bigint;
  availableCents: bigint;
  entries: BudgetLedgerEntryRecord[];
}> {
  const res = await db.query(
    `SELECT id, ledger_id, procurement_id, reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr,
            idempotency_key, actor, reason, external_ref, created_at
       FROM budget_ledger_entries
      WHERE ledger_id = $1
      ORDER BY created_at ASC,
               CASE lifecycle_stage
                 WHEN 'RESERVED' THEN 1
                 WHEN 'APPROVED' THEN 2
                 WHEN 'COMMITTED' THEN 3
                 WHEN 'SETTLED' THEN 4
                 WHEN 'RELEASED' THEN 5
                 ELSE 0
               END ASC,
               id ASC`,
    [ledger.id],
  );
  const entries = res.rows.map(mapEntry);

  // Track the latest lifecycle state per independent reservation_group_id so multiple reservations
  // for the same procurement_id never overwrite each other (fixes VULN-2)
  const latestByGroup = new Map<string, BudgetLedgerEntryRecord>();
  for (const e of entries) {
    latestByGroup.set(e.reservationGroupId, e);
  }

  let reservedCents = 0n;
  let approvedCents = 0n;
  let committedCents = 0n;
  let settledCents = 0n;

  for (const current of latestByGroup.values()) {
    const c = toCents(current.amountLkr);
    if (current.lifecycleStage === "RESERVED") reservedCents += c;
    else if (current.lifecycleStage === "APPROVED") approvedCents += c;
    else if (current.lifecycleStage === "COMMITTED") committedCents += c;
    else if (current.lifecycleStage === "SETTLED") settledCents += c;
  }

  const totalCents = toCents(ledger.totalBudgetLkr);
  const heldCents = reservedCents + approvedCents + committedCents + settledCents;
  const availableCents = totalCents - heldCents;
  return { reservedCents, approvedCents, committedCents, settledCents, availableCents, entries };
}

export function createInternalBudgetLedger(transaction: Transaction) {
  return {
    async createLedger(input: {
      ownerId: string;
      department: string;
      projectCode: string;
      totalBudgetLkr: string;
      approvalThresholdLkr: string;
    }): Promise<InternalBudgetLedgerRecord> {
      const ownerId = idSchema.parse(input.ownerId).toLowerCase();
      const total = positiveLkrAmountSchema.parse(input.totalBudgetLkr);
      const threshold = input.approvalThresholdLkr === "0.00" ? "0.00" : positiveLkrAmountSchema.parse(input.approvalThresholdLkr);
      const dept = input.department.trim();
      const proj = input.projectCode.trim();
      if (!dept || !proj) throw new BudgetLedgerError("department and projectCode are required");

      return transaction(async (db) => {
        const res = await db.query(
          `INSERT INTO internal_budget_ledgers (owner_id, department, project_code, total_budget_lkr, approval_threshold_lkr)
           VALUES ($1, $2, $3, $4::numeric, $5::numeric)
           ON CONFLICT (owner_id, department, project_code) DO UPDATE
             SET updated_at = now()
           RETURNING id, owner_id, department, project_code, currency,
                     total_budget_lkr::text AS total_budget_lkr,
                     approval_threshold_lkr::text AS approval_threshold_lkr,
                     ledger_kind, created_at`,
          [ownerId, dept, proj, total, threshold],
        );
        return mapLedger(res.rows[0]!);
      });
    },

    async getLedgerBalance(ownerId: string, ledgerId: string): Promise<LedgerBalanceSummary | null> {
      const cleanOwner = idSchema.parse(ownerId).toLowerCase();
      const cleanLedger = idSchema.parse(ledgerId).toLowerCase();
      return transaction(async (db) => {
        const res = await db.query(
          `SELECT id, owner_id, department, project_code, currency,
                  total_budget_lkr::text AS total_budget_lkr,
                  approval_threshold_lkr::text AS approval_threshold_lkr,
                  ledger_kind, created_at
             FROM internal_budget_ledgers
            WHERE id = $1 AND owner_id = $2`,
          [cleanLedger, cleanOwner],
        );
        if (res.rows.length !== 1) return null;
        const ledger = mapLedger(res.rows[0]!);
        const bal = await computeBalances(db, ledger);
        return {
          ledger,
          reservedLkr: fromCents(bal.reservedCents),
          approvedLkr: fromCents(bal.approvedCents),
          committedLkr: fromCents(bal.committedCents),
          settledLkr: fromCents(bal.settledCents),
          availableLkr: fromCents(bal.availableCents),
          entries: bal.entries,
        };
      });
    },

    async reserve(input: {
      ownerId: string;
      ledgerId: string;
      procurementId?: string | null;
      amountLkr: string;
      idempotencyKey: string;
      actor: string;
      reason: string;
    }): Promise<LedgerReserveResult> {
      const ownerId = idSchema.parse(input.ownerId).toLowerCase();
      const ledgerId = idSchema.parse(input.ledgerId).toLowerCase();
      const procurementId = input.procurementId ? idSchema.parse(input.procurementId).toLowerCase() : null;
      const amount = positiveLkrAmountSchema.parse(input.amountLkr);
      const key = input.idempotencyKey.trim();
      if (!key) throw new BudgetLedgerError("idempotencyKey is required");

      return transaction(async (db) => {
        // Row-level lock serialises concurrent reservations against this department/project ledger
        const lRes = await db.query(
          `SELECT id, owner_id, department, project_code, currency,
                  total_budget_lkr::text AS total_budget_lkr,
                  approval_threshold_lkr::text AS approval_threshold_lkr,
                  ledger_kind, created_at
             FROM internal_budget_ledgers
            WHERE id = $1 AND owner_id = $2
            FOR UPDATE`,
          [ledgerId, ownerId],
        );
        if (lRes.rows.length !== 1) {
          return { ok: false, code: "LEDGER_NOT_FOUND", message: "Internal budget ledger not found for owner" };
        }
        const ledger = mapLedger(lRes.rows[0]!);

        // Idempotent replay check (strict owner, ledger, procurement & amount isolation)
        const existing = await db.query(
          `SELECT id, ledger_id, procurement_id, owner_id, reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr,
                  idempotency_key, actor, reason, external_ref, created_at
             FROM budget_ledger_entries
            WHERE idempotency_key = $1`,
          [key],
        );
        if (existing.rows.length === 1) {
          const row = existing.rows[0]!;
          const entry = mapEntry(row);
          if (
            String(row.owner_id).toLowerCase() !== ownerId ||
            entry.ledgerId !== ledgerId ||
            entry.procurementId !== procurementId ||
            toCents(entry.amountLkr) !== toCents(amount)
          ) {
            throw new BudgetLedgerError("idempotencyKey already used for a different ledger reservation");
          }
          const bal = await computeBalances(db, ledger);
          return {
            ok: true,
            entry,
            repeated: true,
            requiresApproval: toCents(amount) >= toCents(ledger.approvalThresholdLkr),
            availableAfterLkr: fromCents(bal.availableCents),
          };
        }

        const bal = await computeBalances(db, ledger);
        const reqCents = toCents(amount);
        if (reqCents > bal.availableCents) {
          return {
            ok: false,
            code: "BUDGET_EXCEEDED",
            message: `Requested LKR ${amount} exceeds available internal ledger balance LKR ${fromCents(bal.availableCents)}`,
          };
        }

        const reservationGroupId = randomUUID();
        const inserted = await db.query(
          `INSERT INTO budget_ledger_entries
             (ledger_id, procurement_id, owner_id, reservation_group_id, lifecycle_stage, amount_lkr, idempotency_key, actor, reason)
           VALUES ($1, $2, $3, $4, 'RESERVED', $5::numeric, $6, $7, $8)
           RETURNING id, ledger_id, procurement_id, reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr,
                     idempotency_key, actor, reason, external_ref, created_at`,
          [ledgerId, procurementId, ownerId, reservationGroupId, amount, key, input.actor, input.reason],
        );
        return {
          ok: true,
          entry: mapEntry(inserted.rows[0]!),
          repeated: false,
          requiresApproval: reqCents >= toCents(ledger.approvalThresholdLkr),
          availableAfterLkr: fromCents(bal.availableCents - reqCents),
        };
      });
    },

    async transition(input: {
      ownerId: string;
      ledgerId: string;
      procurementId: string;
      reservationGroupId?: string;
      targetStage: Exclude<LedgerLifecycleStage, "AVAILABLE" | "RESERVED">;
      idempotencyKey: string;
      actor: string;
      reason: string;
      externalRef?: string | null;
    }): Promise<LedgerTransitionResult> {
      const ownerId = idSchema.parse(input.ownerId).toLowerCase();
      const ledgerId = idSchema.parse(input.ledgerId).toLowerCase();
      const procurementId = idSchema.parse(input.procurementId).toLowerCase();
      const targetGroupId = input.reservationGroupId ? idSchema.parse(input.reservationGroupId).toLowerCase() : null;
      const key = input.idempotencyKey.trim();
      if (!key) throw new BudgetLedgerError("idempotencyKey is required");

      return transaction(async (db) => {
        const lRes = await db.query(
          `SELECT id FROM internal_budget_ledgers WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
          [ledgerId, ownerId],
        );
        if (lRes.rows.length !== 1) {
          return { ok: false, code: "LEDGER_NOT_FOUND", message: "Internal budget ledger not found for owner" };
        }

        const existing = await db.query(
          `SELECT id, ledger_id, procurement_id, owner_id, reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr,
                  idempotency_key, actor, reason, external_ref, created_at
             FROM budget_ledger_entries
            WHERE idempotency_key = $1`,
          [key],
        );
        if (existing.rows.length === 1) {
          const row = existing.rows[0]!;
          const entry = mapEntry(row);
          // Strict cross-owner & parameter isolation on idempotent replay (fixes VULN-1)
          if (
            String(row.owner_id).toLowerCase() !== ownerId ||
            entry.ledgerId !== ledgerId ||
            entry.procurementId !== procurementId ||
            entry.lifecycleStage !== input.targetStage ||
            (targetGroupId !== null && entry.reservationGroupId.toLowerCase() !== targetGroupId)
          ) {
            throw new BudgetLedgerError("idempotencyKey already used for a different ledger transition");
          }
          return { ok: true, entry, repeated: true };
        }

        const latestRes = targetGroupId
          ? await db.query(
              `SELECT reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr
                 FROM budget_ledger_entries
                WHERE ledger_id = $1 AND procurement_id = $2 AND owner_id = $3 AND reservation_group_id = $4
                ORDER BY created_at DESC,
                         CASE lifecycle_stage
                           WHEN 'RESERVED' THEN 1
                           WHEN 'APPROVED' THEN 2
                           WHEN 'COMMITTED' THEN 3
                           WHEN 'SETTLED' THEN 4
                           WHEN 'RELEASED' THEN 5
                           ELSE 0
                         END DESC,
                         id DESC
                LIMIT 1`,
              [ledgerId, procurementId, ownerId, targetGroupId],
            )
          : await db.query(
              `SELECT reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr
                 FROM budget_ledger_entries
                WHERE ledger_id = $1 AND procurement_id = $2 AND owner_id = $3
                ORDER BY created_at DESC,
                         CASE lifecycle_stage
                           WHEN 'RESERVED' THEN 1
                           WHEN 'APPROVED' THEN 2
                           WHEN 'COMMITTED' THEN 3
                           WHEN 'SETTLED' THEN 4
                           WHEN 'RELEASED' THEN 5
                           ELSE 0
                         END DESC,
                         id DESC
                LIMIT 1`,
              [ledgerId, procurementId, ownerId],
            );
        if (latestRes.rows.length !== 1) {
          return {
            ok: false,
            code: "INVALID_TRANSITION",
            message: "No active reservation exists for this procurement in the internal budget ledger",
          };
        }
        const currentStage = latestRes.rows[0]!.lifecycle_stage as LedgerLifecycleStage;
        const amountLkr = String(latestRes.rows[0]!.amount_lkr);
        const resolvedGroupId = latestRes.rows[0]!.reservation_group_id
          ? String(latestRes.rows[0]!.reservation_group_id)
          : targetGroupId ?? randomUUID();
        if (!VALID_NEXT_STAGES[currentStage].includes(input.targetStage)) {
          return {
            ok: false,
            code: "INVALID_TRANSITION",
            message: `Cannot transition budget ledger entry from ${currentStage} to ${input.targetStage}`,
          };
        }

        const inserted = await db.query(
          `INSERT INTO budget_ledger_entries
             (ledger_id, procurement_id, owner_id, reservation_group_id, lifecycle_stage, amount_lkr, idempotency_key, actor, reason, external_ref)
           VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8, $9, $10)
           RETURNING id, ledger_id, procurement_id, reservation_group_id, lifecycle_stage, amount_lkr::text AS amount_lkr,
                     idempotency_key, actor, reason, external_ref, created_at`,
          [
            ledgerId,
            procurementId,
            ownerId,
            resolvedGroupId,
            input.targetStage,
            amountLkr,
            key,
            input.actor,
            input.reason,
            input.externalRef ?? null,
          ],
        );
        return { ok: true, entry: mapEntry(inserted.rows[0]!), repeated: false };
      });
    },
  };
}
