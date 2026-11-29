// T7.4 — Unsigned Cardano Preprod escrow settlement transaction builders:
// `buildReleaseTx(actionId, deps)` and `buildRefundTx(actionId, deps)`
// (Blueprint Section 6.5, Section 6.7; Guide Section 4.3 & Section 6 T7.4; DATUM_SPEC.md).
//
// Prototype boundary: buyer-controlled prototype escrow on Cardano Preprod testnet
// (test ADA has no monetary value). Builds UNSIGNED transactions from stored action, owner,
// and lock records only. Never signs and never submits transactions.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MeshTxBuilder,
  SLOT_CONFIG_NETWORK,
  applyCborEncoding,
  mConStr0,
  mConStr1,
  resolvePaymentKeyHash,
  slotToBeginUnixTime,
  unixTimeToEnclosingSlot,
  type IEvaluator,
  type IFetcher,
  type UTxO,
} from "@meshsdk/core";
import { z } from "zod";
import {
  DEFAULT_LOCK_TX_TTL_SECONDS,
  computePreprodValidityWindow,
  tadaToLovelace,
  type PreprodValidityWindow,
  type StoredOwnerRecord,
} from "./lock-tx.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const DEFAULT_PLUTUS_JSON_PATH = path.join(REPO_ROOT, "contracts/cardano/plutus.json");
export const ESCROW_VALIDATOR_TITLE = "escrow.escrow.spend";
const MIN_COLLATERAL_LOVELACE = 5_000_000n;
const MIN_SETTLEMENT_TTL_SECONDS = 60;
const MAX_SETTLEMENT_TTL_SECONDS = 1800;

const HEX_28_BYTES_RE = /^[0-9a-f]{56}$/;
const HEX_32_BYTES_RE = /^[0-9a-f]{64}$/;
const UTXO_REF_RE = /^([0-9a-f]{64})#(0|[1-9][0-9]*)$/;
const TADA_6_DECIMALS_RE = /^(0|[1-9]\d{0,11})\.(\d{6})$/;

export type SettlementTxErrorCode =
  | "ACTION_NOT_FOUND"
  | "INVALID_ACTION_TYPE"
  | "ACTION_NOT_EXECUTABLE"
  | "ACTION_ALREADY_SETTLED"
  | "ACTION_HASH_MISMATCH"
  | "INVALID_ACTION_PAYLOAD"
  | "OWNER_NOT_FOUND"
  | "OWNER_MISMATCH"
  | "OWNER_KEY_UNREGISTERED"
  | "LOCK_TX_MISSING"
  | "ESCROW_UTXO_NOT_FOUND"
  | "ESCROW_UTXO_INSUFFICIENT"
  | "INVALID_ADDRESS"
  | "NETWORK_NOT_TESTNET"
  | "DEADLINE_NOT_PASSED"
  | "INVALID_TTL"
  | "INSUFFICIENT_UTXOS"
  | "COLLATERAL_MISSING"
  | "VALIDATOR_LOAD_FAILED"
  | "TX_BUILD_FAILED";

export class SettlementTxError extends Error {
  readonly code: SettlementTxErrorCode;

  constructor(code: SettlementTxErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SettlementTxError";
    this.code = code;
  }
}

/** Minimal stored `actions` row fields required to build release/refund transactions. */
export interface StoredSettlementActionRecord {
  readonly id: string;
  readonly procurement_id: string;
  readonly owner_id: string;
  readonly action_type: string;
  readonly status: string;
  readonly canonical_payload: string;
  readonly action_hash: string;
}

/** Minimal stored `chain_transactions` lock record required to locate the escrow UTxO. */
export interface StoredLockChainRecord {
  readonly tx_hash: string;
  readonly escrow_utxo_ref: string | null;
  readonly status: string;
  /** True if a release or refund transaction has already settled this escrow. */
  readonly settled?: boolean;
}

/** Injectable read-only database adapter for loading stored action, owner, and lock state. */
export interface SettlementTxDataReader {
  getActionById(actionId: string): Promise<StoredSettlementActionRecord | null>;
  getOwnerById(ownerId: string): Promise<StoredOwnerRecord | null>;
  getLockTransactionByProcurementId(procurementId: string): Promise<StoredLockChainRecord | null>;
}

/** Minimal MeshTxBuilder Plutus V3 spend surface used by `buildReleaseTx` and `buildRefundTx`. */
export interface SettlementTxBuilderLike {
  spendingPlutusScriptV3(): this;
  txIn(
    txHash: string,
    txIndex: number,
    amount?: Array<{ unit: string; quantity: string }>,
    address?: string,
  ): this;
  txInScript(scriptCbor: string): this;
  txInInlineDatumPresent(): this;
  txInRedeemerValue(redeemer: unknown, type?: "Mesh" | "CBOR" | "JSON"): this;
  requiredSignerHash(pubKeyHash: string): this;
  txInCollateral(
    txHash: string,
    txIndex: number,
    amount?: Array<{ unit: string; quantity: string }>,
    address?: string,
  ): this;
  txOut(address: string, amount: Array<{ unit: string; quantity: string }>): this;
  changeAddress(address: string): this;
  selectUtxosFrom(extraInputs: UTxO[]): this;
  invalidBefore(slot: number): this;
  invalidHereafter(slot: number): this;
  complete(): Promise<string>;
}

export interface BuildSettlementTxDeps {
  /** Injectable DB reader for stored action, owner, and lock transaction records. */
  readonly db: SettlementTxDataReader;
  /** Injectable script UTxO lookup at the stored `escrow_script_address`. */
  readonly getScriptUtxos?: (scriptAddress: string) => Promise<UTxO[]>;
  /** Injectable buyer wallet UTxO lookup (for fees & separate collateral). */
  readonly getBuyerUtxos?: (ownerAddress: string) => Promise<UTxO[]>;
  /** Optional Mesh fetcher (e.g. `BlockfrostProvider`) for default UTxO lookup / MeshTxBuilder. */
  readonly fetcher?: IFetcher;
  /** Optional Mesh evaluator for default MeshTxBuilder. */
  readonly evaluator?: IEvaluator;
  /** Optional compiled double-CBOR Plutus V3 script hex (defaults to loading `contracts/cardano/plutus.json`). */
  readonly scriptCbor?: string;
  /** Optional path to `plutus.json` (defaults to `contracts/cardano/plutus.json`). */
  readonly plutusJsonPath?: string;
  /** Optional builder factory for deterministic unit tests; defaults to `new MeshTxBuilder(...)`. */
  readonly createTxBuilder?: () => SettlementTxBuilderLike;
  /** Optional address-to-key-hash resolver override for unit tests; defaults to Mesh `resolvePaymentKeyHash`. */
  readonly resolveKeyHash?: (address: string) => string;
  /** Optional clock override in Unix ms for deterministic testing (defaults to `Date.now`). */
  readonly nowMs?: () => number;
  /** Short transaction TTL in seconds (60..1800, defaults to 300). */
  readonly ttlSeconds?: number;
}

export interface BuiltSettlementTx {
  /** Unsigned Cardano transaction CBOR hex (for the owner's wallet to sign; never submitted here). */
  readonly unsignedTxCborHex: string;
  readonly kind: "release" | "refund";
  readonly escrowUtxoRef: string;
  readonly collateralUtxoRef: string;
  readonly scriptAddress: string;
  readonly recipientAddress: string;
  readonly recipientKeyHash: string;
  readonly lockedAmountLovelace: bigint;
  readonly requiredSigners: readonly [string];
  readonly redeemer: ReturnType<typeof mConStr0> | ReturnType<typeof mConStr1>;
  readonly invalidBeforeSlot: number;
  readonly invalidAfterSlot: number;
  readonly validUntilIso: string;
}

const storedActionPayloadSchema = z.object({
  procurement_id: z.string().min(1),
  owner_id: z.string().min(1),
  supplier_id: z.string().min(1),
  payee_address: z.string().min(1),
  settlement_asset: z.literal("tADA"),
  escrow_amount_tada: z.string().regex(TADA_6_DECIMALS_RE),
  escrow_script_address: z.string().min(1),
  refund_deadline: z.iso.datetime(),
  expiry: z.iso.datetime(),
  nonce: z.string().min(1),
});

function assertTestnetAddress(address: string, label: string): string {
  const trimmed = address.trim();
  if (trimmed.length === 0) {
    throw new SettlementTxError("INVALID_ADDRESS", `${label} must not be empty.`);
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("addr1") || lower.startsWith("stake1")) {
    throw new SettlementTxError(
      "NETWORK_NOT_TESTNET",
      `Refusing Mainnet address for ${label}. Cardano Preprod testnet only (addr_test1...).`,
    );
  }
  if (!lower.startsWith("addr_test1")) {
    throw new SettlementTxError(
      "INVALID_ADDRESS",
      `${label} must be a Cardano Preprod testnet Bech32 address (addr_test1...).`,
    );
  }
  return trimmed;
}

/**
 * Loads the compiled Plutus V3 escrow validator from `contracts/cardano/plutus.json`
 * and applies double-CBOR encoding expected by Mesh `MeshTxBuilder.txInScript`.
 */
export function loadEscrowValidatorCbor(plutusJsonPath: string = DEFAULT_PLUTUS_JSON_PATH): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(plutusJsonPath, "utf8"));
  } catch (err) {
    throw new SettlementTxError("VALIDATOR_LOAD_FAILED", "Failed to read contracts/cardano/plutus.json.", {
      cause: err,
    });
  }

  const validators = (parsed as { validators?: unknown })?.validators;
  if (!Array.isArray(validators)) {
    throw new SettlementTxError("VALIDATOR_LOAD_FAILED", "plutus.json is missing validators array.");
  }

  const def = validators.find(
    (v): v is { title: string; compiledCode: string } =>
      v !== null &&
      typeof v === "object" &&
      (v as { title?: unknown }).title === ESCROW_VALIDATOR_TITLE &&
      typeof (v as { compiledCode?: unknown }).compiledCode === "string",
  );
  if (!def) {
    throw new SettlementTxError(
      "VALIDATOR_LOAD_FAILED",
      `Validator "${ESCROW_VALIDATOR_TITLE}" was not found in plutus.json.`,
    );
  }

  return applyCborEncoding(def.compiledCode);
}

function getUtxoLovelace(utxo: UTxO): bigint {
  let total = 0n;
  for (const asset of utxo.output.amount) {
    if (asset.unit === "lovelace") {
      if (!/^\d+$/.test(asset.quantity)) {
        throw new SettlementTxError(
          "ESCROW_UTXO_INSUFFICIENT",
          "Escrow UTxO contains an invalid lovelace quantity.",
        );
      }
      total += BigInt(asset.quantity);
    }
  }
  return total;
}

/**
 * Selects a pure-ADA collateral UTxO from the buyer's wallet UTxOs that is distinct from the escrow UTxO
 * and holds at least 5 tADA (`5,000,000` lovelace), matching `contracts/cardano/scripts/manual-escrow.mjs`.
 */
export function selectCollateralUtxo(buyerUtxos: readonly UTxO[], escrowUtxoRef: string): UTxO {
  const candidates = buyerUtxos.filter(
    (u) => `${u.input.txHash}#${String(u.input.outputIndex)}` !== escrowUtxoRef,
  );
  const pureAda = candidates.find((u) => {
    if (u.output.amount.length !== 1) return false;
    const lovelace = u.output.amount[0];
    return (
      lovelace.unit === "lovelace" &&
      /^\d+$/.test(lovelace.quantity) &&
      BigInt(lovelace.quantity) >= MIN_COLLATERAL_LOVELACE
    );
  });
  if (!pureAda) {
    throw new SettlementTxError(
      "COLLATERAL_MISSING",
      "Buyer wallet has no separate pure-ADA UTxO (>= 5 tADA) available for Plutus collateral.",
    );
  }
  return pureAda;
}

/**
 * Computes a Cardano Preprod validity window for a refund transaction, enforcing that the
 * validity range starts STRICTLY AFTER `refundDeadlineMs` (`slotToBeginUnixTime(invalidBeforeSlot) > refundDeadlineMs`).
 * Refuses if `nowMs` is at or before `refundDeadlineMs` (including one slot earlier).
 */
export function computeRefundValidityWindow(
  nowMs: number,
  refundDeadlineMs: bigint,
  ttlSeconds: number = DEFAULT_LOCK_TX_TTL_SECONDS,
): PreprodValidityWindow {
  if (!Number.isFinite(nowMs) || nowMs < SLOT_CONFIG_NETWORK.preprod.zeroTime) {
    throw new SettlementTxError("INVALID_TTL", "Current timestamp is before Cardano Preprod zeroTime.");
  }
  if (
    !Number.isInteger(ttlSeconds) ||
    ttlSeconds < MIN_SETTLEMENT_TTL_SECONDS ||
    ttlSeconds > MAX_SETTLEMENT_TTL_SECONDS
  ) {
    throw new SettlementTxError(
      "INVALID_TTL",
      `Refund transaction TTL must be an integer between ${String(MIN_SETTLEMENT_TTL_SECONDS)} and ${String(MAX_SETTLEMENT_TTL_SECONDS)} seconds.`,
    );
  }

  const invalidBeforeSlot = unixTimeToEnclosingSlot(nowMs, SLOT_CONFIG_NETWORK.preprod);
  const slotStartMs = BigInt(slotToBeginUnixTime(invalidBeforeSlot, SLOT_CONFIG_NETWORK.preprod));

  // Blueprint §6.7 & DATUM_SPEC.md: refund validity range MUST start strictly after refund_deadline.
  if (slotStartMs <= refundDeadlineMs) {
    throw new SettlementTxError(
      "DEADLINE_NOT_PASSED",
      "Refusing to build refund transaction: Preprod validity start slot is not strictly after refund_deadline.",
    );
  }

  const validUntilMs = nowMs + ttlSeconds * 1000;
  const invalidAfterSlot = unixTimeToEnclosingSlot(validUntilMs, SLOT_CONFIG_NETWORK.preprod);

  return {
    invalidBeforeSlot,
    invalidAfterSlot,
    validUntilIso: new Date(validUntilMs).toISOString(),
  };
}

async function buildSettlementTx(
  kind: "release" | "refund",
  actionId: string,
  deps: BuildSettlementTxDeps,
): Promise<BuiltSettlementTx> {
  if (typeof actionId !== "string" || actionId.trim().length === 0) {
    throw new SettlementTxError("ACTION_NOT_FOUND", "actionId must be a non-empty string.");
  }

  const action = await deps.db.getActionById(actionId);
  if (action === null) {
    throw new SettlementTxError("ACTION_NOT_FOUND", `Stored action "${actionId}" was not found.`);
  }

  const expectedActionType = kind === "release" ? "ESCROW_RELEASE" : "ESCROW_REFUND";
  if (action.action_type !== expectedActionType) {
    throw new SettlementTxError(
      "INVALID_ACTION_TYPE",
      `Expected action_type "${expectedActionType}", got "${action.action_type}".`,
    );
  }

  if (action.status === "SUCCEEDED") {
    throw new SettlementTxError(
      "ACTION_ALREADY_SETTLED",
      `Refusing to build ${kind} transaction: action "${actionId}" is already settled (SUCCEEDED).`,
    );
  }
  // D17: release and refund stay PENDING_APPROVAL until the owner signs this very transaction, so the prepare step
  // must be able to build it from PENDING_APPROVAL. Execute inspects the signed result.
  if (action.status !== "APPROVED" && action.status !== "PENDING_APPROVAL") {
    throw new SettlementTxError(
      "ACTION_NOT_EXECUTABLE",
      `Refusing to build ${kind} transaction for action in status "${action.status}" (expected "APPROVED" or "PENDING_APPROVAL").`,
    );
  }

  const recomputedHash = createHash("sha256")
    .update(Buffer.from(action.canonical_payload, "utf8"))
    .digest("hex");
  if (recomputedHash !== action.action_hash) {
    throw new SettlementTxError(
      "ACTION_HASH_MISMATCH",
      "Stored canonical_payload SHA-256 does not match stored action_hash.",
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(action.canonical_payload);
  } catch (err) {
    throw new SettlementTxError("INVALID_ACTION_PAYLOAD", "Stored canonical_payload is not valid JSON.", {
      cause: err,
    });
  }

  const payloadResult = storedActionPayloadSchema.safeParse(parsedJson);
  if (!payloadResult.success) {
    throw new SettlementTxError(
      "INVALID_ACTION_PAYLOAD",
      "Stored canonical_payload failed schema validation.",
    );
  }
  const payload = payloadResult.data;

  if (payload.owner_id !== action.owner_id) {
    throw new SettlementTxError("OWNER_MISMATCH", "Stored payload owner_id does not match action owner_id.");
  }

  const scriptAddress = assertTestnetAddress(payload.escrow_script_address, "escrow_script_address");
  const supplierAddress = assertTestnetAddress(payload.payee_address, "payee_address");

  const owner = await deps.db.getOwnerById(action.owner_id);
  if (owner === null) {
    throw new SettlementTxError("OWNER_NOT_FOUND", `Registered owner "${action.owner_id}" was not found.`);
  }
  if (
    owner.payment_key_hash === null ||
    !HEX_28_BYTES_RE.test(owner.payment_key_hash) ||
    owner.owner_address === null
  ) {
    throw new SettlementTxError(
      "OWNER_KEY_UNREGISTERED",
      "Owner record is missing a registered testnet owner_address or 28-byte payment_key_hash.",
    );
  }

  const buyerAddress = assertTestnetAddress(owner.owner_address, "owner_address");
  const resolveKeyHash = deps.resolveKeyHash ?? resolvePaymentKeyHash;

  let derivedBuyerKeyHash: string;
  try {
    derivedBuyerKeyHash = resolveKeyHash(buyerAddress).toLowerCase();
  } catch (err) {
    throw new SettlementTxError(
      "OWNER_KEY_UNREGISTERED",
      "Failed to resolve payment key hash from registered owner_address.",
      { cause: err },
    );
  }
  if (derivedBuyerKeyHash !== owner.payment_key_hash) {
    throw new SettlementTxError(
      "OWNER_KEY_UNREGISTERED",
      "Registered owner_address payment key hash does not match owner.payment_key_hash.",
    );
  }

  let supplierKeyHash: string;
  try {
    supplierKeyHash = resolveKeyHash(supplierAddress).toLowerCase();
  } catch (err) {
    throw new SettlementTxError(
      "INVALID_ADDRESS",
      "Failed to resolve supplier payment key hash from stored payee_address.",
      { cause: err },
    );
  }

  const lockRecord = await deps.db.getLockTransactionByProcurementId(action.procurement_id);
  if (lockRecord === null || lockRecord.escrow_utxo_ref === null) {
    throw new SettlementTxError(
      "LOCK_TX_MISSING",
      `No stored lock transaction / escrow_utxo_ref found for procurement "${action.procurement_id}".`,
    );
  }
  if (lockRecord.settled === true) {
    throw new SettlementTxError(
      "ACTION_ALREADY_SETTLED",
      `Escrow UTxO "${lockRecord.escrow_utxo_ref}" is already settled.`,
    );
  }
  const utxoMatch = UTXO_REF_RE.exec(lockRecord.escrow_utxo_ref);
  if (!utxoMatch || !HEX_32_BYTES_RE.test(lockRecord.tx_hash) || utxoMatch[1] !== lockRecord.tx_hash) {
    throw new SettlementTxError(
      "LOCK_TX_MISSING",
      "Stored lock transaction has an invalid or mismatched escrow_utxo_ref.",
    );
  }
  const escrowTxHash = utxoMatch[1];
  const escrowOutputIndex = Number(utxoMatch[2]);

  const lockedAmountLovelace = tadaToLovelace(payload.escrow_amount_tada);
  const refundDeadlineMsNum = Date.parse(payload.refund_deadline);
  if (!Number.isFinite(refundDeadlineMsNum) || refundDeadlineMsNum <= 0) {
    throw new SettlementTxError("INVALID_ACTION_PAYLOAD", "Stored refund_deadline is invalid.");
  }
  const refundDeadlineMs = BigInt(Math.trunc(refundDeadlineMsNum));

  const nowMs = (deps.nowMs ?? Date.now)();
  const validity =
    kind === "refund"
      ? computeRefundValidityWindow(nowMs, refundDeadlineMs, deps.ttlSeconds)
      : computePreprodValidityWindow(nowMs, deps.ttlSeconds);

  const getScriptUtxos =
    deps.getScriptUtxos ??
    (deps.fetcher !== undefined
      ? (addr: string) => deps.fetcher!.fetchAddressUTxOs(addr)
      : undefined);
  const getBuyerUtxos =
    deps.getBuyerUtxos ??
    (deps.fetcher !== undefined
      ? (addr: string) => deps.fetcher!.fetchAddressUTxOs(addr)
      : undefined);

  if (getScriptUtxos === undefined || getBuyerUtxos === undefined) {
    throw new SettlementTxError(
      "INSUFFICIENT_UTXOS",
      "UTxO fetchers are not configured (provide deps.getScriptUtxos/deps.getBuyerUtxos or deps.fetcher).",
    );
  }

  const [scriptUtxos, buyerUtxos] = await Promise.all([
    getScriptUtxos(scriptAddress),
    getBuyerUtxos(buyerAddress),
  ]);

  const escrowUtxo = scriptUtxos.find(
    (u) => u.input.txHash === escrowTxHash && u.input.outputIndex === escrowOutputIndex,
  );
  if (!escrowUtxo) {
    throw new SettlementTxError(
      "ESCROW_UTXO_NOT_FOUND",
      `Escrow UTxO "${lockRecord.escrow_utxo_ref}" was not found at script address "${scriptAddress}".`,
    );
  }
  const escrowLovelace = getUtxoLovelace(escrowUtxo);
  if (escrowLovelace < lockedAmountLovelace) {
    throw new SettlementTxError(
      "ESCROW_UTXO_INSUFFICIENT",
      `Escrow UTxO "${lockRecord.escrow_utxo_ref}" holds ${escrowLovelace.toString()} lovelace, which is less than stored escrow_amount_tada (${lockedAmountLovelace.toString()} lovelace).`,
    );
  }

  if (!Array.isArray(buyerUtxos) || buyerUtxos.length === 0) {
    throw new SettlementTxError(
      "INSUFFICIENT_UTXOS",
      "Buyer testnet address has no spendable UTxOs for fees and collateral.",
    );
  }

  const collateral = selectCollateralUtxo(buyerUtxos, lockRecord.escrow_utxo_ref);
  const collateralUtxoRef = `${collateral.input.txHash}#${String(collateral.input.outputIndex)}`;
  const scriptCbor = deps.scriptCbor ?? loadEscrowValidatorCbor(deps.plutusJsonPath);

  const redeemer = kind === "release" ? mConStr0([]) : mConStr1([]);
  const recipientAddress = kind === "release" ? supplierAddress : buyerAddress;
  const recipientKeyHash = kind === "release" ? supplierKeyHash : owner.payment_key_hash;

  const txBuilder =
    deps.createTxBuilder?.() ??
    new MeshTxBuilder({
      fetcher: deps.fetcher,
      evaluator: deps.evaluator,
      verbose: false,
    });

  let unsignedTxCborHex: string;
  try {
    unsignedTxCborHex = await txBuilder
      .spendingPlutusScriptV3()
      .txIn(
        escrowUtxo.input.txHash,
        escrowUtxo.input.outputIndex,
        escrowUtxo.output.amount,
        escrowUtxo.output.address,
      )
      .txInScript(scriptCbor)
      .txInInlineDatumPresent()
      .txInRedeemerValue(redeemer, "Mesh")
      .requiredSignerHash(owner.payment_key_hash)
      .txInCollateral(
        collateral.input.txHash,
        collateral.input.outputIndex,
        collateral.output.amount,
        collateral.output.address,
      )
      .txOut(recipientAddress, [{ unit: "lovelace", quantity: lockedAmountLovelace.toString() }])
      .changeAddress(buyerAddress)
      .selectUtxosFrom(buyerUtxos)
      .invalidBefore(validity.invalidBeforeSlot)
      .invalidHereafter(validity.invalidAfterSlot)
      .complete();
  } catch (err) {
    throw new SettlementTxError("TX_BUILD_FAILED", `Failed to build unsigned escrow ${kind} transaction.`, {
      cause: err,
    });
  }

  if (
    typeof unsignedTxCborHex !== "string" ||
    !/^[0-9a-fA-F]+$/.test(unsignedTxCborHex) ||
    unsignedTxCborHex.length % 2 !== 0
  ) {
    throw new SettlementTxError("TX_BUILD_FAILED", "Transaction builder returned invalid unsigned CBOR hex.");
  }

  return {
    unsignedTxCborHex,
    kind,
    escrowUtxoRef: lockRecord.escrow_utxo_ref,
    collateralUtxoRef,
    scriptAddress,
    recipientAddress,
    recipientKeyHash,
    lockedAmountLovelace,
    requiredSigners: [owner.payment_key_hash],
    redeemer,
    invalidBeforeSlot: validity.invalidBeforeSlot,
    invalidAfterSlot: validity.invalidAfterSlot,
    validUntilIso: validity.validUntilIso,
  };
}

/**
 * T7.4 — Builds an UNSIGNED Cardano Preprod escrow **release** transaction (`Release` redeemer `mConStr0([])`).
 * Pays at least `locked_amount` to the stored supplier `payee_address` and requires the buyer's signature.
 * Never signs and never submits.
 */
export async function buildReleaseTx(
  actionId: string,
  deps: BuildSettlementTxDeps,
): Promise<BuiltSettlementTx> {
  return buildSettlementTx("release", actionId, deps);
}

/**
 * T7.4 — Builds an UNSIGNED Cardano Preprod escrow **refund** transaction (`Refund` redeemer `mConStr1([])`).
 * Enforces validity range starting strictly after `refund_deadline`, pays the buyer, and requires the buyer's signature.
 * Never signs and never submits.
 */
export async function buildRefundTx(
  actionId: string,
  deps: BuildSettlementTxDeps,
): Promise<BuiltSettlementTx> {
  return buildSettlementTx("refund", actionId, deps);
}
