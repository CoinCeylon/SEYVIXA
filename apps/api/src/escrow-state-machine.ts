// Policy-Governed Multi-Party Escrow Lifecycle State Machine (Migration 0008)
// Advances escrow orchestration beyond bare lock/release by enforcing:
//   CREATED -> FUNDED -> SUPPLIER_ACKNOWLEDGED -> DELIVERY_PENDING -> DELIVERY_CONFIRMED
//   -> RELEASE_PENDING -> RELEASED
// Alternative outcomes: DISPUTED, REFUND_PENDING, REFUNDED, EXPIRED, CANCELLED.
//
// Security & Honesty Boundary:
//   - Role permissions (owner, supplier, arbiter, system) are enforced server-side.
//   - Duplicate settlement and unauthorized release are blocked; events are append-only in PostgreSQL.
//   - Never exposes signing keys to AI agents; testnet (preprod) is the mandatory default.
//   - On-chain settlement uses Cardano Preprod (`contracts/cardano/validators/escrow.ak`), which
//     currently enforces buyer signature + supplier payout (Release) and post-deadline buyer payout (Refund).
//     This service adds multi-party policy governance & dispute tracking without claiming trustless on-chain arbitration.

import { idSchema } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { getOwnedProcurement, supplierExists } from "./owner-scope.ts";

export type EscrowLifecycleStatus =
  | "CREATED"
  | "FUNDED"
  | "SUPPLIER_ACKNOWLEDGED"
  | "DELIVERY_PENDING"
  | "DELIVERY_CONFIRMED"
  | "RELEASE_PENDING"
  | "RELEASED"
  | "DISPUTED"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "EXPIRED"
  | "CANCELLED";

export type EscrowActorRole = "owner" | "supplier" | "arbiter" | "system";

export interface EscrowLifecycleEvent {
  readonly id: string;
  readonly escrowId: string;
  readonly fromStatus: EscrowLifecycleStatus | null;
  readonly toStatus: EscrowLifecycleStatus;
  readonly actorRole: EscrowActorRole;
  readonly actorId: string;
  readonly txHash: string | null;
  readonly reason: string;
  readonly createdAt: string;
}

export interface EscrowLifecycleRecord {
  readonly id: string;
  readonly procurementId: string;
  readonly ownerId: string;
  readonly supplierId: string;
  readonly actionId: string | null;
  readonly network: "preprod" | "preview";
  readonly status: EscrowLifecycleStatus;
  readonly amountTada: string;
  readonly scriptAddress: string;
  readonly lockTxHash: string | null;
  readonly settlementTxHash: string | null;
  readonly refundDeadline: string;
  readonly supplierAckedAt: string | null;
  readonly deliveryConfirmedAt: string | null;
  readonly disputeReason: string | null;
  readonly disputeResolution: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly events: readonly EscrowLifecycleEvent[];
}

export type EscrowStateMachineResult =
  | { readonly ok: true; readonly escrow: EscrowLifecycleRecord; readonly repeated?: boolean }
  | { readonly ok: false; readonly status: 400 | 403 | 404 | 409; readonly error: string; readonly message: string };

const HEX_64_RE = /^[0-9a-f]{64}$/i;
const TESTNET_ADDR_RE = /^addr_test1[0-9a-z]+$/;

const ALLOWED_TRANSITIONS: Readonly<Record<EscrowLifecycleStatus, readonly EscrowLifecycleStatus[]>> = {
  CREATED: ["FUNDED", "CANCELLED", "EXPIRED"],
  FUNDED: ["SUPPLIER_ACKNOWLEDGED", "DISPUTED", "REFUND_PENDING", "EXPIRED"],
  SUPPLIER_ACKNOWLEDGED: ["DELIVERY_PENDING", "DISPUTED", "EXPIRED"],
  DELIVERY_PENDING: ["DELIVERY_CONFIRMED", "DISPUTED", "EXPIRED"],
  DELIVERY_CONFIRMED: ["RELEASE_PENDING", "DISPUTED"],
  RELEASE_PENDING: ["RELEASED", "DISPUTED"],
  RELEASED: [],
  DISPUTED: ["RELEASE_PENDING", "REFUND_PENDING"],
  REFUND_PENDING: ["REFUNDED"],
  REFUNDED: [],
  EXPIRED: ["REFUND_PENDING"],
  CANCELLED: [],
};

const ALLOWED_ROLES_FOR_TARGET: Readonly<Record<EscrowLifecycleStatus, readonly EscrowActorRole[]>> = {
  CREATED: ["owner"],
  FUNDED: ["owner"],
  SUPPLIER_ACKNOWLEDGED: ["supplier"],
  DELIVERY_PENDING: ["supplier"],
  DELIVERY_CONFIRMED: ["owner"],
  RELEASE_PENDING: ["owner", "arbiter"],
  RELEASED: ["owner", "system"],
  DISPUTED: ["owner", "supplier"],
  REFUND_PENDING: ["owner", "arbiter"],
  REFUNDED: ["owner", "system"],
  EXPIRED: ["system", "owner"],
  CANCELLED: ["owner"],
};

function toIso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function toIsoOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : toIso(v);
}

async function loadEscrowWithEvents(
  db: Queryable,
  escrowId: string,
  ownerId: string,
): Promise<EscrowLifecycleRecord | null> {
  const res = await db.query(
    `SELECT * FROM escrow_lifecycle_records WHERE id = $1 AND owner_id = $2`,
    [escrowId, ownerId],
  );
  if (res.rows.length !== 1) return null;
  const r = res.rows[0]!;
  const evRes = await db.query(
    `SELECT id, escrow_id, from_status, to_status, actor_role, actor_id, tx_hash, reason, created_at
       FROM escrow_lifecycle_events
      WHERE escrow_id = $1 AND owner_id = $2
      ORDER BY created_at ASC, id ASC`,
    [escrowId, ownerId],
  );
  return {
    id: String(r.id),
    procurementId: String(r.procurement_id),
    ownerId: String(r.owner_id),
    supplierId: String(r.supplier_id),
    actionId: r.action_id ? String(r.action_id) : null,
    network: String(r.network) as "preprod" | "preview",
    status: String(r.status) as EscrowLifecycleStatus,
    amountTada: String(r.amount_tada),
    scriptAddress: String(r.script_address),
    lockTxHash: r.lock_tx_hash ? String(r.lock_tx_hash) : null,
    settlementTxHash: r.settlement_tx_hash ? String(r.settlement_tx_hash) : null,
    refundDeadline: toIso(r.refund_deadline),
    supplierAckedAt: toIsoOrNull(r.supplier_acked_at),
    deliveryConfirmedAt: toIsoOrNull(r.delivery_confirmed_at),
    disputeReason: r.dispute_reason ? String(r.dispute_reason) : null,
    disputeResolution: r.dispute_resolution ? String(r.dispute_resolution) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
    events: evRes.rows.map((e) => ({
      id: String(e.id),
      escrowId: String(e.escrow_id),
      fromStatus: e.from_status ? (String(e.from_status) as EscrowLifecycleStatus) : null,
      toStatus: String(e.to_status) as EscrowLifecycleStatus,
      actorRole: String(e.actor_role) as EscrowActorRole,
      actorId: String(e.actor_id),
      txHash: e.tx_hash ? String(e.tx_hash) : null,
      reason: String(e.reason),
      createdAt: toIso(e.created_at),
    })),
  };
}

export async function createEscrowLifecycle(
  db: Queryable,
  input: {
    readonly ownerId: string;
    readonly procurementId: string;
    readonly supplierId: string;
    readonly actionId?: string | null;
    readonly amountTada: string;
    readonly scriptAddress: string;
    readonly refundDeadline: Date;
    readonly now?: Date;
  },
): Promise<EscrowStateMachineResult> {
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const procurementId = idSchema.parse(input.procurementId).toLowerCase();
  const supplierId = idSchema.parse(input.supplierId).toLowerCase();
  const actionId = input.actionId ? idSchema.parse(input.actionId).toLowerCase() : null;
  const now = input.now ?? new Date();

  if (!TESTNET_ADDR_RE.test(input.scriptAddress)) {
    return {
      ok: false,
      status: 400,
      error: "MAINNET_OR_INVALID_SCRIPT_ADDRESS",
      message: "Escrow lifecycle requires a valid Cardano testnet (addr_test1...) script address; mainnet is blocked by default",
    };
  }
  if (!(await getOwnedProcurement(db, ownerId, procurementId))) {
    return { ok: false, status: 404, error: "PROCUREMENT_NOT_FOUND", message: "Procurement not found for owner" };
  }
  if (!(await supplierExists(db, supplierId))) {
    return { ok: false, status: 404, error: "SUPPLIER_NOT_FOUND", message: "Supplier not found" };
  }

  // Idempotent / anti-duplicate creation per procurement
  const existing = await db.query(
    `SELECT id FROM escrow_lifecycle_records WHERE procurement_id = $1 AND owner_id = $2`,
    [procurementId, ownerId],
  );
  if (existing.rows.length === 1) {
    const rec = await loadEscrowWithEvents(db, String(existing.rows[0]!.id), ownerId);
    if (rec) return { ok: true, escrow: rec, repeated: true };
  }

  const res = await db.query(
    `INSERT INTO escrow_lifecycle_records
       (procurement_id, owner_id, supplier_id, action_id, network, status, amount_tada, script_address, refund_deadline, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'preprod', 'CREATED', $5, $6, $7, $8, $8)
     ON CONFLICT (procurement_id) DO NOTHING
     RETURNING id`,
    [procurementId, ownerId, supplierId, actionId, input.amountTada, input.scriptAddress, input.refundDeadline, now],
  );
  if (res.rows.length === 0) {
    const raced = await getEscrowLifecycleByProcurement(db, ownerId, procurementId);
    if (raced) return { ok: true, escrow: raced, repeated: true };
    return { ok: false, status: 409, error: "ESCROW_ALREADY_EXISTS", message: "Escrow lifecycle record already exists" };
  }
  const escrowId = String(res.rows[0]!.id);
  await db.query(
    `INSERT INTO escrow_lifecycle_events (escrow_id, owner_id, from_status, to_status, actor_role, actor_id, reason, created_at)
     VALUES ($1, $2, NULL, 'CREATED', 'owner', $3, 'Policy-governed escrow lifecycle created on Cardano Preprod', $4)`,
    [escrowId, ownerId, `owner:${ownerId}`, now],
  );

  const loaded = await loadEscrowWithEvents(db, escrowId, ownerId);
  return { ok: true, escrow: loaded! };
}

export type EscrowTransaction = <T>(fn: (txDb: Queryable) => Promise<T>) => Promise<T>;

export async function transitionEscrowLifecycle(
  db: Queryable,
  input: {
    readonly escrowId: string;
    readonly ownerId: string;
    readonly targetStatus: EscrowLifecycleStatus;
    readonly actorRole: EscrowActorRole;
    readonly actorId: string;
    readonly reason: string;
    readonly txHash?: string | null;
    readonly idempotencyKey?: string | null;
    readonly now?: Date;
    /** Optional PostgreSQL transaction wrapper; when omitted, executes on `db` directly (caller holds tx). */
    readonly transaction?: EscrowTransaction;
  },
): Promise<EscrowStateMachineResult> {
  const escrowId = idSchema.parse(input.escrowId).toLowerCase();
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const now = input.now ?? new Date();

  const runInTx = input.transaction ?? (async <T>(fn: (txDb: Queryable) => Promise<T>) => fn(db));

  return runInTx(async (txDb) => {
    // 1. Acquire PostgreSQL row-level lock FOR UPDATE to serialize concurrent conflicting transitions
    const lockRes = await txDb.query(
      `SELECT id FROM escrow_lifecycle_records WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
      [escrowId, ownerId],
    );
    if (lockRes.rows.length !== 1) {
      return { ok: false, status: 404, error: "ESCROW_NOT_FOUND", message: "Escrow lifecycle record not found for owner" };
    }

    // 2. Re-read authoritative locked state & events after obtaining the row lock
    const current = await loadEscrowWithEvents(txDb, escrowId, ownerId);
    if (!current) {
      return { ok: false, status: 404, error: "ESCROW_NOT_FOUND", message: "Escrow lifecycle record not found for owner" };
    }

    const idem = input.idempotencyKey?.trim() || null;
    if (idem) {
      const dup = await txDb.query(
        `SELECT escrow_id, owner_id, to_status FROM escrow_lifecycle_events WHERE idempotency_key = $1`,
        [idem],
      );
      if (dup.rows.length === 1) {
        const row = dup.rows[0]!;
        if (
          String(row.owner_id).toLowerCase() !== ownerId ||
          String(row.escrow_id).toLowerCase() !== escrowId ||
          String(row.to_status) !== input.targetStatus
        ) {
          return {
            ok: false,
            status: 409,
            error: "IDEMPOTENCY_KEY_CONFLICT",
            message: "Idempotency key already used for a different escrow transition",
          };
        }
        return { ok: true, escrow: current, repeated: true };
      }
    }

    // 3. Enforce role permissions & actor identity binding (agents are never valid actor roles)
    if (!ALLOWED_ROLES_FOR_TARGET[input.targetStatus].includes(input.actorRole)) {
      return {
        ok: false,
        status: 403,
        error: "ESCROW_ROLE_FORBIDDEN",
        message: `Role '${input.actorRole}' is not authorized to transition escrow to ${input.targetStatus}`,
      };
    }
    const cleanActorId = input.actorId.trim();
    if (
      input.actorRole === "supplier" &&
      cleanActorId.toLowerCase() !== `supplier:${current.supplierId}` &&
      cleanActorId.toLowerCase() !== current.supplierId
    ) {
      return {
        ok: false,
        status: 403,
        error: "ESCROW_SUPPLIER_IDENTITY_MISMATCH",
        message: "Supplier actor identity does not match the escrow's bound supplier",
      };
    }
    if (
      input.actorRole === "owner" &&
      cleanActorId.toLowerCase() !== `owner:${ownerId}` &&
      cleanActorId.toLowerCase() !== ownerId
    ) {
      return {
        ok: false,
        status: 403,
        error: "ESCROW_OWNER_IDENTITY_MISMATCH",
        message: "Owner actor identity does not match the escrow's bound owner",
      };
    }

    // 4. Enforce strict state machine transitions & prevent duplicate settlement
    if (!ALLOWED_TRANSITIONS[current.status].includes(input.targetStatus)) {
      return {
        ok: false,
        status: 409,
        error: "INVALID_ESCROW_TRANSITION",
        message: `Cannot transition escrow from ${current.status} to ${input.targetStatus}`,
      };
    }

    // 5. Time-based expiration guard
    if (input.targetStatus === "EXPIRED" && now < new Date(current.refundDeadline)) {
      return {
        ok: false,
        status: 409,
        error: "REFUND_DEADLINE_NOT_REACHED",
        message: `Escrow cannot expire before refund_deadline (${current.refundDeadline})`,
      };
    }

    // 6. On-chain tx hash validation for FUNDED / RELEASED / REFUNDED
    let txHash: string | null = input.txHash?.trim().toLowerCase() || null;
    if (input.targetStatus === "FUNDED" || input.targetStatus === "RELEASED" || input.targetStatus === "REFUNDED") {
      if (!txHash || !HEX_64_RE.test(txHash)) {
        return {
          ok: false,
          status: 400,
          error: "INVALID_TX_HASH",
          message: `Transition to ${input.targetStatus} requires a verified 64-hex Cardano Preprod txHash`,
        };
      }
    } else {
      txHash = null;
    }

    // 7. Atomically update state and append immutable audit event inside the locked transaction
    await txDb.query(
      `UPDATE escrow_lifecycle_records
          SET status = $2,
              lock_tx_hash = CASE WHEN $2 = 'FUNDED' THEN $3 ELSE lock_tx_hash END,
              settlement_tx_hash = CASE WHEN $2 IN ('RELEASED', 'REFUNDED') THEN $3 ELSE settlement_tx_hash END,
              supplier_acked_at = CASE WHEN $2 = 'SUPPLIER_ACKNOWLEDGED' THEN $4 ELSE supplier_acked_at END,
              delivery_confirmed_at = CASE WHEN $2 = 'DELIVERY_CONFIRMED' THEN $4 ELSE delivery_confirmed_at END,
              dispute_reason = CASE WHEN $2 = 'DISPUTED' THEN $5 ELSE dispute_reason END,
              dispute_resolution = CASE WHEN status = 'DISPUTED' AND $2 IN ('RELEASE_PENDING', 'REFUND_PENDING') THEN $5 ELSE dispute_resolution END,
              updated_at = $4
        WHERE id = $1 AND owner_id = $6`,
      [escrowId, input.targetStatus, txHash, now, input.reason.trim(), ownerId],
    );

    await txDb.query(
      `INSERT INTO escrow_lifecycle_events
         (escrow_id, owner_id, from_status, to_status, actor_role, actor_id, tx_hash, reason, idempotency_key, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        escrowId,
        ownerId,
        current.status,
        input.targetStatus,
        input.actorRole,
        cleanActorId,
        txHash,
        input.reason.trim(),
        idem,
        now,
      ],
    );

    const updated = await loadEscrowWithEvents(txDb, escrowId, ownerId);
    return { ok: true, escrow: updated! };
  });
}

export async function getEscrowLifecycleByProcurement(
  db: Queryable,
  ownerId: string,
  procurementId: string,
): Promise<EscrowLifecycleRecord | null> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanProc = idSchema.parse(procurementId).toLowerCase();
  const res = await db.query(
    `SELECT id FROM escrow_lifecycle_records WHERE procurement_id = $1 AND owner_id = $2`,
    [cleanProc, cleanOwner],
  );
  if (res.rows.length !== 1) return null;
  return loadEscrowWithEvents(db, String(res.rows[0]!.id), cleanOwner);
}
