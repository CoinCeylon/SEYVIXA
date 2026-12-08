// T7.6 — Escrow prepare handlers for Blueprint Section 7:
//   POST /api/escrows              (prepare unsigned ESCROW_LOCK)
//   POST /api/escrows/:id/release  (prepare unsigned ESCROW_RELEASE)
//   POST /api/escrows/:id/refund   (prepare unsigned ESCROW_REFUND)
//
// Prototype boundary: buyer-controlled prototype escrow on Cardano Preprod testnet
// (test ADA has no monetary value). Loads the stored action, owner, and lock records
// strictly scoped to the session owner, builds an UNSIGNED transaction via `@seyvixa/chain`,
// and returns it for the owner's wallet to sign. Never submits transactions and never
// reads transaction fields from the request body.

import type { IEvaluator, IFetcher, UTxO } from "@meshsdk/core";
import {
  LockTxError,
  SettlementTxError,
  buildLockTx,
  buildRefundTx,
  buildReleaseTx,
  type LockTxBuilderLike,
  type LockTxDataReader,
  type SettlementTxBuilderLike,
  type SettlementTxDataReader,
  type StoredLockActionRecord,
  type StoredLockChainRecord,
  type StoredOwnerRecord,
  type StoredSettlementActionRecord,
} from "@seyvixa/chain";
import type { Queryable } from "./agent-auth.ts";

export interface EscrowPrepareDeps {
  /** Preprod escrow validator script address (`addr_test1...`) from server config. */
  readonly scriptAddress: string;
  /** Optional Mesh fetcher (e.g. `BlockfrostProvider`) for UTxO lookups. */
  readonly fetcher?: IFetcher;
  /** Optional Mesh evaluator for Plutus V3 settlement builders. */
  readonly evaluator?: IEvaluator;
  /** Injectable buyer UTxO lookup (for deterministic unit tests). */
  readonly getBuyerUtxos?: (ownerAddress: string) => Promise<UTxO[]>;
  /** Injectable script UTxO lookup (for deterministic unit tests). */
  readonly getScriptUtxos?: (scriptAddress: string) => Promise<UTxO[]>;
  /** Injectable lock tx builder factory (for deterministic unit tests). */
  readonly createLockTxBuilder?: () => LockTxBuilderLike;
  /** Injectable settlement tx builder factory (for deterministic unit tests). */
  readonly createSettlementTxBuilder?: () => SettlementTxBuilderLike;
  /** Optional override for payment key hash resolution in unit tests. */
  readonly resolveKeyHash?: (address: string) => string;
  /** Optional lock/settlement TTL in seconds (60..1800). */
  readonly ttlSeconds?: number;
}

export type EscrowPrepareSuccess = {
  readonly ok: true;
  readonly action_id: string;
  readonly action_type: "ESCROW_LOCK" | "ESCROW_RELEASE" | "ESCROW_REFUND";
  readonly unsigned_tx: string;
  readonly valid_until: string;
  readonly script_address: string;
};

export type EscrowPrepareFailure =
  | { readonly ok: false; readonly status: 404; readonly error: "NOT_FOUND" }
  | { readonly ok: false; readonly status: 409; readonly error: "ACTION_NOT_EXECUTABLE" }
  | { readonly ok: false; readonly status: 500; readonly error: "INTERNAL_ERROR" };

export type EscrowPrepareResult = EscrowPrepareSuccess | EscrowPrepareFailure;

type StoredActionRow = {
  id: string;
  procurement_id: string;
  owner_id: string;
  action_type: string;
  status: string;
  canonical_payload: string;
  action_hash: string;
  commitment_salt: string | null;
  external_ref: string | null;
};

async function loadOwnedAction(
  db: Queryable,
  ownerId: string,
  actionId: string,
): Promise<StoredActionRow | null> {
  const result = await db.query(
    `SELECT id, procurement_id, owner_id, action_type, status, canonical_payload, action_hash, commitment_salt, external_ref
       FROM actions
      WHERE id = $1 AND owner_id = $2`,
    [actionId, ownerId],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id as string,
    procurement_id: row.procurement_id as string,
    owner_id: row.owner_id as string,
    action_type: row.action_type as string,
    status: row.status as string,
    canonical_payload: row.canonical_payload as string,
    action_hash: row.action_hash as string,
    commitment_salt: (row.commitment_salt as string | null) ?? null,
    external_ref: (row.external_ref as string | null) ?? null,
  };
}

async function loadOwnerRecord(db: Queryable, ownerId: string): Promise<StoredOwnerRecord | null> {
  const result = await db.query(
    "SELECT id, owner_address, payment_key_hash FROM users WHERE id = $1",
    [ownerId],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id as string,
    owner_address: (row.owner_address as string | null) ?? null,
    payment_key_hash: (row.payment_key_hash as string | null) ?? null,
  };
}

async function loadSucceededLockContext(
  db: Queryable,
  ownerId: string,
  procurementId: string,
): Promise<{
  lockActionId: string;
  chainTxId: string | null;
  lockRecord: StoredLockChainRecord;
} | null> {
  // The lock action for this procurement & owner must have SUCCEEDED (DV1 / D46).
  const lockActionResult = await db.query(
    `SELECT id, external_ref
       FROM actions
      WHERE procurement_id = $1 AND owner_id = $2 AND action_type = 'ESCROW_LOCK' AND status = 'SUCCEEDED'
      ORDER BY updated_at DESC
      LIMIT 1`,
    [procurementId, ownerId],
  );
  const lockAction = lockActionResult.rows[0];
  if (lockAction === undefined) return null;

  const lockActionId = lockAction.id as string;
  const externalRef = (lockAction.external_ref as string | null) ?? null;
  if (externalRef === null) return null;

  // Fail closed: require a stored chain_transactions lock row with an explicit non-null escrow_utxo_ref.
  // Never guess or synthesize `#0` when the on-chain UTxO reference is not recorded.
  const chainResult = await db.query(
    `SELECT id, tx_hash, escrow_utxo_ref, status
       FROM chain_transactions
      WHERE tx_hash = $1 AND kind = 'ESCROW_LOCK'
      LIMIT 1`,
    [externalRef],
  );
  const chainRow = chainResult.rows[0];
  if (chainRow === undefined) return null;

  const chainTxId = chainRow.id as string;
  const txHash = (chainRow.tx_hash as string | null) ?? null;
  const escrowUtxoRef = (chainRow.escrow_utxo_ref as string | null) ?? null;
  const status = (chainRow.status as string | null) ?? null;
  if (txHash === null || escrowUtxoRef === null || escrowUtxoRef.trim().length === 0 || status === null) {
    return null;
  }

  // Check if a release or refund action for this procurement has already SUCCEEDED.
  const settledResult = await db.query(
    `SELECT 1 FROM actions
      WHERE procurement_id = $1 AND owner_id = $2
        AND action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')
        AND status = 'SUCCEEDED'
      LIMIT 1`,
    [procurementId, ownerId],
  );
  const settled = settledResult.rows.length > 0;

  return {
    lockActionId,
    chainTxId,
    lockRecord: {
      tx_hash: txHash,
      escrow_utxo_ref: escrowUtxoRef,
      status,
      settled,
    },
  };
}

function mapBuilderError(err: unknown): EscrowPrepareFailure {
  if (err instanceof LockTxError) {
    if (err.code === "ACTION_NOT_FOUND") return { ok: false, status: 404, error: "NOT_FOUND" };
    if (err.code === "TX_BUILD_FAILED") return { ok: false, status: 500, error: "INTERNAL_ERROR" };
    return { ok: false, status: 409, error: "ACTION_NOT_EXECUTABLE" };
  }
  if (err instanceof SettlementTxError) {
    if (err.code === "ACTION_NOT_FOUND") return { ok: false, status: 404, error: "NOT_FOUND" };
    if (err.code === "TX_BUILD_FAILED" || err.code === "VALIDATOR_LOAD_FAILED") {
      return { ok: false, status: 500, error: "INTERNAL_ERROR" };
    }
    return { ok: false, status: 409, error: "ACTION_NOT_EXECUTABLE" };
  }
  return { ok: false, status: 500, error: "INTERNAL_ERROR" };
}

/**
 * Prepares an unsigned `ESCROW_LOCK` transaction for `POST /api/escrows`.
 * Reads only the session owner's stored `action_id` and never submits.
 */
export async function prepareEscrowLock(
  db: Queryable,
  ownerId: string,
  actionId: string,
  deps: EscrowPrepareDeps,
  now: Date,
): Promise<EscrowPrepareResult> {
  const action = await loadOwnedAction(db, ownerId, actionId);
  if (action === null) return { ok: false, status: 404, error: "NOT_FOUND" };
  if (action.action_type !== "ESCROW_LOCK" || action.status !== "APPROVED") {
    return { ok: false, status: 409, error: "ACTION_NOT_EXECUTABLE" };
  }

  // Prevent duplicate escrow creation: refuse if this procurement already has an active or confirmed lock.
  const existingLock = await db.query(
    `SELECT 1
       FROM actions
      WHERE procurement_id = $1
        AND owner_id = $2
        AND action_type = 'ESCROW_LOCK'
        AND id <> $3
        AND status IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')
      LIMIT 1`,
    [action.procurement_id, ownerId, action.id],
  );
  if (existingLock.rows.length > 0) {
    return { ok: false, status: 409, error: "ACTION_NOT_EXECUTABLE" };
  }

  const reader: LockTxDataReader = {
    async getActionById(id: string): Promise<StoredLockActionRecord | null> {
      return id === action.id ? action : null;
    },
    async getOwnerById(id: string): Promise<StoredOwnerRecord | null> {
      return id === ownerId ? loadOwnerRecord(db, ownerId) : null;
    },
  };

  try {
    const built = await buildLockTx(action.id, {
      scriptAddress: deps.scriptAddress,
      db: reader,
      fetcher: deps.fetcher,
      evaluator: deps.evaluator,
      getBuyerUtxos: deps.getBuyerUtxos,
      createTxBuilder: deps.createLockTxBuilder,
      resolveKeyHash: deps.resolveKeyHash,
      nowMs: () => now.getTime(),
      ttlSeconds: deps.ttlSeconds,
    });
    return {
      ok: true,
      action_id: action.id,
      action_type: "ESCROW_LOCK",
      unsigned_tx: built.unsignedTxCborHex,
      valid_until: built.validUntilIso,
      script_address: built.scriptAddress,
    };
  } catch (err) {
    return mapBuilderError(err);
  }
}

async function prepareEscrowSettlement(
  kind: "release" | "refund",
  db: Queryable,
  ownerId: string,
  escrowId: string,
  actionId: string,
  deps: EscrowPrepareDeps,
  now: Date,
): Promise<EscrowPrepareResult> {
  const expectedType = kind === "release" ? "ESCROW_RELEASE" : "ESCROW_REFUND";
  const action = await loadOwnedAction(db, ownerId, actionId);
  if (action === null) return { ok: false, status: 404, error: "NOT_FOUND" };

  // D17: release and refund stay PENDING_APPROVAL until the owner signs the transaction this route prepares.
  if (action.action_type !== expectedType || (action.status !== "APPROVED" && action.status !== "PENDING_APPROVAL")) {
    return { ok: false, status: 409, error: "ACTION_NOT_EXECUTABLE" };
  }

  // Release and refund are refused until the lock action has SUCCEEDED (DV1 / D46).
  const lockCtx = await loadSucceededLockContext(db, ownerId, action.procurement_id);
  if (lockCtx === null) {
    return { ok: false, status: 409, error: "ACTION_NOT_EXECUTABLE" };
  }

  // Verify the URL `:id` matches this owned escrow (procurement_id, lock action_id, or lock chain_tx id).
  const normalizedEscrowId = escrowId.toLowerCase();
  const matchesEscrow =
    normalizedEscrowId === action.procurement_id.toLowerCase() ||
    normalizedEscrowId === lockCtx.lockActionId.toLowerCase() ||
    (lockCtx.chainTxId !== null && normalizedEscrowId === lockCtx.chainTxId.toLowerCase());
  if (!matchesEscrow) {
    return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  const reader: SettlementTxDataReader = {
    async getActionById(id: string): Promise<StoredSettlementActionRecord | null> {
      return id === action.id ? action : null;
    },
    async getOwnerById(id: string): Promise<StoredOwnerRecord | null> {
      return id === ownerId ? loadOwnerRecord(db, ownerId) : null;
    },
    async getLockTransactionByProcurementId(pid: string): Promise<StoredLockChainRecord | null> {
      return pid === action.procurement_id ? lockCtx.lockRecord : null;
    },
  };

  try {
    const builderFn = kind === "release" ? buildReleaseTx : buildRefundTx;
    const built = await builderFn(action.id, {
      db: reader,
      fetcher: deps.fetcher,
      evaluator: deps.evaluator,
      getScriptUtxos: deps.getScriptUtxos,
      getBuyerUtxos: deps.getBuyerUtxos,
      createTxBuilder: deps.createSettlementTxBuilder,
      resolveKeyHash: deps.resolveKeyHash,
      nowMs: () => now.getTime(),
      ttlSeconds: deps.ttlSeconds,
    });
    return {
      ok: true,
      action_id: action.id,
      action_type: expectedType,
      unsigned_tx: built.unsignedTxCborHex,
      valid_until: built.validUntilIso,
      script_address: built.scriptAddress,
    };
  } catch (err) {
    return mapBuilderError(err);
  }
}

/** Prepares an unsigned `ESCROW_RELEASE` transaction for `POST /api/escrows/:id/release`. */
export function prepareEscrowRelease(
  db: Queryable,
  ownerId: string,
  escrowId: string,
  actionId: string,
  deps: EscrowPrepareDeps,
  now: Date,
): Promise<EscrowPrepareResult> {
  return prepareEscrowSettlement("release", db, ownerId, escrowId, actionId, deps, now);
}

/** Prepares an unsigned `ESCROW_REFUND` transaction for `POST /api/escrows/:id/refund`. */
export function prepareEscrowRefund(
  db: Queryable,
  ownerId: string,
  escrowId: string,
  actionId: string,
  deps: EscrowPrepareDeps,
  now: Date,
): Promise<EscrowPrepareResult> {
  return prepareEscrowSettlement("refund", db, ownerId, escrowId, actionId, deps, now);
}
