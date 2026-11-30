// T7.5 — Signed transaction inspection and submission:
// `inspectSignedTx(signedTx, actionId, deps)` and `submitTx(signedTx, deps)`
// (Blueprint Section 6.2, Section 6.7, Section 7; Guide Section 4.3 & Section 6 T7.5; DATUM_SPEC.md).
//
// Prototype boundary: buyer-controlled prototype escrow on Cardano Preprod testnet
// (test ADA has no monetary value). `inspectSignedTx` checks a wallet-signed transaction
// strictly against stored server state (action, owner, lock record) and returns `TX_MISMATCH`
// (decision D4) on any deviation. `submitTx` submits through an injected chain provider
// without running policy/action checks — callers (`POST /api/actions/execute`) MUST call
// `inspectSignedTx` first.

import { createHash, createPublicKey, verify as cryptoVerify } from "node:crypto";
import {
  SLOT_CONFIG_NETWORK,
  cst,
  resolvePaymentKeyHash,
  slotToBeginUnixTime,
} from "@meshsdk/core";
import { z } from "zod";
import {
  computeActionCommitment,
  tadaToLovelace,
  type StoredOwnerRecord,
} from "./lock-tx.ts";
import type { StoredLockChainRecord } from "./settlement-tx.ts";

/** Default upper bound on transaction fee (5 tADA) to catch malformed or abusive fees. */
export const DEFAULT_MAX_FEE_LOVELACE = 5_000_000n;
/** Default upper bound on declared total collateral (10 tADA). */
export const DEFAULT_MAX_COLLATERAL_LOVELACE = 10_000_000n;
/** Maximum number of collateral inputs accepted by Preprod protocol parameters. */
const MAX_COLLATERAL_INPUTS = 3;

const HEX_28_BYTES_RE = /^[0-9a-f]{56}$/;
const HEX_32_BYTES_RE = /^[0-9a-f]{64}$/;
const HEX_EVEN_RE = /^[0-9a-f]+$/i;
const UTXO_REF_RE = /^([0-9a-f]{64})#(0|[1-9][0-9]*)$/;
const TADA_6_DECIMALS_RE = /^(0|[1-9]\d{0,11})\.(\d{6})$/;

/** ASN.1 DER SubjectPublicKeyInfo prefix for raw 32-byte Ed25519 public keys (RFC 8410). */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Stored `actions` row fields required by `inspectSignedTx`. */
export interface StoredInspectActionRecord {
  readonly id: string;
  readonly procurement_id: string;
  readonly owner_id: string;
  readonly action_type: string;
  readonly status: string;
  readonly canonical_payload: string;
  readonly action_hash: string;
  /** Server-generated commitment salt stored at evaluate time (required for ESCROW_LOCK). */
  readonly commitment_salt: string | null;
}

/** Injectable read-only database adapter for loading stored action, owner, and lock state. */
export interface InspectTxDataReader {
  getActionById(actionId: string): Promise<StoredInspectActionRecord | null>;
  getOwnerById(ownerId: string): Promise<StoredOwnerRecord | null>;
  getLockTransactionByProcurementId(procurementId: string): Promise<StoredLockChainRecord | null>;
}

/** Injectable dependencies for `inspectSignedTx`. */
export interface InspectSignedTxDeps {
  readonly db: InspectTxDataReader;
  /** Optional override for payment key hash resolution (defaults to Mesh `resolvePaymentKeyHash`). */
  readonly resolveKeyHash?: (address: string) => string;
  /** Upper bound on transaction fee in lovelace (defaults to 5 tADA). */
  readonly maxFeeLovelace?: bigint;
  /** Upper bound on declared total collateral in lovelace (defaults to 10 tADA). */
  readonly maxCollateralLovelace?: bigint;
}

/** Result of `inspectSignedTx`: either `{ ok: true, txHash }` or `{ ok: false, code: "TX_MISMATCH", reason }`. */
export type InspectSignedTxResult =
  | { readonly ok: true; readonly txHash: string }
  | { readonly ok: false; readonly code: "TX_MISMATCH"; readonly reason: string };

/** Minimal injectable chain-data submitter (satisfied by Mesh `BlockfrostProvider`). */
export interface TxSubmitterLike {
  submitTx(signedTx: string): Promise<string>;
}

/** Injectable dependencies for `submitTx`. */
export interface SubmitTxDeps {
  readonly submitter: TxSubmitterLike;
}

/** Result of `submitTx`. */
export interface SubmitTxResult {
  readonly txHash: string;
}

// The stored payload has no action_type field: Blueprint Section 8 keeps action_type in its own column and the shared
// payload schema is strict (packages/shared action-payload.ts). A payload that does carry one must still agree with the row.
const storedEscrowPayloadSchema = z.object({
  action_type: z.enum(["ESCROW_LOCK", "ESCROW_RELEASE", "ESCROW_REFUND"]).optional(),
  procurement_id: z.string().min(1),
  payee_address: z.string().min(1),
  escrow_amount_tada: z.string().regex(TADA_6_DECIMALS_RE),
  escrow_script_address: z.string().min(1),
  refund_deadline: z.iso.datetime(),
  expiry: z.iso.datetime(),
  nonce: z.string().min(1),
});

function mismatch(reason: string): InspectSignedTxResult {
  return { ok: false, code: "TX_MISMATCH", reason };
}

function isPreprodTestnetAddress(address: string): boolean {
  const lower = address.trim().toLowerCase();
  if (lower.startsWith("addr1") || lower.startsWith("stake1")) {
    return false;
  }
  return lower.startsWith("addr_test1");
}

function sha256Hex(utf8: string): string {
  return createHash("sha256").update(Buffer.from(utf8, "utf8")).digest("hex");
}

function verifyEd25519Signature(rawPubKeyHex: string, rawSigHex: string, txHashHex: string): boolean {
  if (rawPubKeyHex.length !== 64 || rawSigHex.length !== 128 || !HEX_32_BYTES_RE.test(txHashHex)) {
    return false;
  }
  try {
    const pubKeyBytes = Buffer.from(rawPubKeyHex, "hex");
    const sigBytes = Buffer.from(rawSigHex, "hex");
    const msgBytes = Buffer.from(txHashHex, "hex");
    const spkiKey = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, pubKeyBytes]),
      format: "der",
      type: "spki",
    });
    return cryptoVerify(null, msgBytes, spkiKey, sigBytes);
  } catch {
    return false;
  }
}

function computeEd25519KeyHashHex(rawPubKeyHex: string): string {
  const pubKeyBytes = Buffer.from(rawPubKeyHex, "hex");
  return String(cst.blake2b.hash(pubKeyBytes, 28)).toLowerCase();
}

function hasValidOwnerWitness(
  tx: cst.Transaction,
  txHashHex: string,
  expectedOwnerKeyHash: string,
): boolean {
  const vkeys = tx.witnessSet().vkeys()?.values() ?? [];
  for (const witness of vkeys) {
    const pubKeyHex = String(witness.vkey()).toLowerCase();
    const sigHex = String(witness.signature()).toLowerCase();
    if (pubKeyHex.length !== 64 || !HEX_EVEN_RE.test(pubKeyHex)) {
      continue;
    }
    const keyHash = computeEd25519KeyHashHex(pubKeyHex);
    if (keyHash === expectedOwnerKeyHash && verifyEd25519Signature(pubKeyHex, sigHex, txHashHex)) {
      return true;
    }
  }
  return false;
}

function decodeCstTransaction(signedTx: string): cst.Transaction | null {
  if (typeof signedTx !== "string") return null;
  const trimmed = signedTx.trim();
  if (trimmed.length === 0 || trimmed.length % 2 !== 0 || !HEX_EVEN_RE.test(trimmed)) {
    return null;
  }
  try {
    return cst.Transaction.fromCbor(cst.HexBlob(trimmed.toLowerCase()));
  } catch {
    return null;
  }
}

function parseEscrowInlineDatum(
  datumData: cst.PlutusData,
): {
  buyer: string;
  supplier: string;
  lockedAmount: bigint;
  refundDeadline: bigint;
  actionCommitment: string;
} | null {
  const constr = datumData.asConstrPlutusData();
  if (!constr || constr.getAlternative() !== 0n) {
    return null;
  }
  const fields = constr.getData();
  if (fields.getLength() !== 5) {
    return null;
  }
  const buyerBytes = fields.get(0).asBoundedBytes();
  const supplierBytes = fields.get(1).asBoundedBytes();
  const lockedAmount = fields.get(2).asInteger();
  const refundDeadline = fields.get(3).asInteger();
  const commitmentBytes = fields.get(4).asBoundedBytes();

  if (
    buyerBytes === undefined ||
    supplierBytes === undefined ||
    lockedAmount === undefined ||
    refundDeadline === undefined ||
    commitmentBytes === undefined
  ) {
    return null;
  }

  return {
    buyer: Buffer.from(buyerBytes).toString("hex").toLowerCase(),
    supplier: Buffer.from(supplierBytes).toString("hex").toLowerCase(),
    lockedAmount,
    refundDeadline,
    actionCommitment: Buffer.from(commitmentBytes).toString("hex").toLowerCase(),
  };
}

function isEmptyConstrAlternative(data: cst.PlutusData, expectedAlt: bigint): boolean {
  const constr = data.asConstrPlutusData();
  if (!constr) return false;
  return constr.getAlternative() === expectedAlt && constr.getData().getLength() === 0;
}

function canonicalSortInputs(
  inputs: readonly cst.TransactionInput[],
): Array<{ txHash: string; outputIndex: number; ref: string }> {
  return inputs
    .map((inp) => {
      const txHash = String(inp.transactionId()).toLowerCase();
      const outputIndex = Number(inp.index());
      return { txHash, outputIndex, ref: `${txHash}#${String(outputIndex)}` };
    })
    .sort((a, b) => {
      if (a.txHash < b.txHash) return -1;
      if (a.txHash > b.txHash) return 1;
      return a.outputIndex - b.outputIndex;
    });
}

/**
 * Inspects a wallet-signed Cardano Preprod transaction against the stored action,
 * owner record, and lock record before submission (Blueprint §6.2, §6.7, §7).
 *
 * Returns `{ ok: true, txHash }` only if every check passes. Any mismatch returns
 * `{ ok: false, code: "TX_MISMATCH", reason }` (decision D4).
 */
export async function inspectSignedTx(
  signedTx: string,
  actionId: string,
  deps: InspectSignedTxDeps,
): Promise<InspectSignedTxResult> {
  if (typeof actionId !== "string" || actionId.trim().length === 0) {
    return mismatch("actionId is empty.");
  }

  const tx = decodeCstTransaction(signedTx);
  if (!tx) {
    return mismatch("Signed transaction is not valid CBOR hex.");
  }

  if (tx.isValid() === false) {
    return mismatch("Signed transaction is marked isValid=false.");
  }

  const txHash = String(tx.getId()).toLowerCase();
  if (!HEX_32_BYTES_RE.test(txHash)) {
    return mismatch("Decoded transaction hash is invalid.");
  }

  // 1. Load and validate stored action & owner state (never trust caller payload)
  const action = await deps.db.getActionById(actionId);
  if (!action) {
    return mismatch(`Stored action "${actionId}" was not found.`);
  }
  if (
    action.action_type !== "ESCROW_LOCK" &&
    action.action_type !== "ESCROW_RELEASE" &&
    action.action_type !== "ESCROW_REFUND"
  ) {
    return mismatch(`Unsupported action_type "${action.action_type}".`);
  }
  if (action.status !== "APPROVED") {
    return mismatch(`Stored action status is "${action.status}"; expected "APPROVED".`);
  }
  if (!HEX_32_BYTES_RE.test(action.action_hash)) {
    return mismatch("Stored action_hash is not a valid 32-byte hex digest.");
  }
  if (sha256Hex(action.canonical_payload) !== action.action_hash) {
    return mismatch("Stored canonical_payload hash does not match stored action_hash.");
  }

  let parsedPayloadJson: unknown;
  try {
    parsedPayloadJson = JSON.parse(action.canonical_payload);
  } catch {
    return mismatch("Stored canonical_payload is not valid JSON.");
  }
  const payloadParsed = storedEscrowPayloadSchema.safeParse(parsedPayloadJson);
  if (!payloadParsed.success) {
    return mismatch("Stored canonical_payload failed schema validation.");
  }
  const payload = payloadParsed.data;
  if (
    (payload.action_type !== undefined && payload.action_type !== action.action_type) ||
    payload.procurement_id !== action.procurement_id
  ) {
    return mismatch("Stored payload action_type or procurement_id does not match action row.");
  }

  const owner = await deps.db.getOwnerById(action.owner_id);
  if (!owner || owner.id !== action.owner_id) {
    return mismatch("Stored owner record was not found or mismatched.");
  }
  if (
    typeof owner.payment_key_hash !== "string" ||
    !HEX_28_BYTES_RE.test(owner.payment_key_hash.toLowerCase())
  ) {
    return mismatch("Owner has no registered 28-byte payment_key_hash.");
  }
  if (typeof owner.owner_address !== "string" || owner.owner_address.trim().length === 0) {
    return mismatch("Owner has no registered owner_address.");
  }
  const ownerKeyHash = owner.payment_key_hash.toLowerCase();

  const buyerAddress = owner.owner_address.trim();
  const scriptAddress = payload.escrow_script_address.trim();
  const supplierAddress = payload.payee_address.trim();

  if (
    !isPreprodTestnetAddress(buyerAddress) ||
    !isPreprodTestnetAddress(scriptAddress) ||
    !isPreprodTestnetAddress(supplierAddress)
  ) {
    return mismatch("One or more stored addresses are not Cardano Preprod testnet addresses.");
  }

  const resolveKeyHash = deps.resolveKeyHash ?? resolvePaymentKeyHash;
  let buyerKeyHashFromAddr: string;
  let supplierKeyHash: string;
  try {
    buyerKeyHashFromAddr = resolveKeyHash(buyerAddress).toLowerCase();
    supplierKeyHash = resolveKeyHash(supplierAddress).toLowerCase();
  } catch {
    return mismatch("Failed to resolve payment key hash from stored address.");
  }
  if (buyerKeyHashFromAddr !== ownerKeyHash) {
    return mismatch("Stored buyer wallet address payment key hash does not match owner_key_hash.");
  }

  const lockedAmountLovelace = tadaToLovelace(payload.escrow_amount_tada);
  const refundDeadlineMsNum = Date.parse(payload.refund_deadline);
  if (!Number.isFinite(refundDeadlineMsNum) || refundDeadlineMsNum <= 0) {
    return mismatch("Stored refund_deadline is invalid.");
  }
  const refundDeadlineMs = BigInt(Math.trunc(refundDeadlineMsNum));

  // 2. Common transaction body & witness checks
  const body = tx.body();
  const maxFeeLovelace = deps.maxFeeLovelace ?? DEFAULT_MAX_FEE_LOVELACE;
  const maxCollateralLovelace = deps.maxCollateralLovelace ?? DEFAULT_MAX_COLLATERAL_LOVELACE;

  const fee = body.fee();
  if (fee <= 0n || fee > maxFeeLovelace) {
    return mismatch(`Transaction fee ${fee.toString()} lovelace is outside allowed bounds (1..${maxFeeLovelace.toString()}).`);
  }

  const totalCollateral = body.totalCollateral();
  if (totalCollateral !== undefined && (totalCollateral < 0n || totalCollateral > maxCollateralLovelace)) {
    return mismatch(`Declared totalCollateral ${totalCollateral.toString()} exceeds upper bound ${maxCollateralLovelace.toString()}.`);
  }

  const collateralInputs = body.collateral()?.values() ?? [];
  if (collateralInputs.length > MAX_COLLATERAL_INPUTS) {
    return mismatch(`Transaction has ${String(collateralInputs.length)} collateral inputs; maximum allowed is ${String(MAX_COLLATERAL_INPUTS)}.`);
  }

  // Reject unexpected transaction features (mints, certs, withdrawals, governance)
  const mintMap = body.mint();
  if (mintMap !== undefined && mintMap.size > 0) {
    return mismatch("Unexpected token minting in escrow transaction.");
  }
  const withdrawals = body.withdrawals();
  if (withdrawals !== undefined && withdrawals.size > 0) {
    return mismatch("Unexpected reward withdrawals in escrow transaction.");
  }
  const certs = body.certs();
  if (certs !== undefined && certs.values().length > 0) {
    return mismatch("Unexpected certificates in escrow transaction.");
  }
  const voting = body.votingProcedures();
  if (voting !== undefined && voting.toCore().length > 0) {
    return mismatch("Unexpected voting procedures in escrow transaction.");
  }
  const proposals = body.proposalProcedures();
  if (proposals !== undefined && proposals.values().length > 0) {
    return mismatch("Unexpected proposal procedures in escrow transaction.");
  }
  const donation = body.donation();
  if (donation !== undefined && donation > 0n) {
    return mismatch("Unexpected treasury donation in escrow transaction.");
  }

  // Check every output address is a Preprod testnet address
  const outputs = body.outputs();
  if (outputs.length === 0) {
    return mismatch("Transaction has no outputs.");
  }
  const decodedOutputs = outputs.map((out) => ({
    address: out.address().toBech32(),
    coin: out.amount().coin(),
    multiasset: out.amount().multiasset(),
    datum: out.datum(),
  }));
  for (const out of decodedOutputs) {
    if (!isPreprodTestnetAddress(out.address)) {
      return mismatch("Transaction contains a non-Preprod output address.");
    }
  }

  // Check owner's Ed25519 signature witness over the transaction body hash
  if (!hasValidOwnerWitness(tx, txHash, ownerKeyHash)) {
    return mismatch("Missing or invalid owner Ed25519 witness signature over transaction body.");
  }

  const redeemers = tx.witnessSet().redeemers()?.values() ?? [];

  // 3. Action-type specific checks
  if (action.action_type === "ESCROW_LOCK") {
    if (typeof action.commitment_salt !== "string" || !HEX_32_BYTES_RE.test(action.commitment_salt)) {
      return mismatch("Stored action is missing a valid 32-byte lowercase hex commitment_salt required for ESCROW_LOCK.");
    }
    if (redeemers.length > 0) {
      return mismatch("ESCROW_LOCK transaction must not contain Plutus redeemers / script spends.");
    }

    const scriptOutputs = decodedOutputs.filter((o) => o.address === scriptAddress);
    if (scriptOutputs.length !== 1) {
      return mismatch(`Expected exactly 1 output to escrow script address; found ${String(scriptOutputs.length)}.`);
    }

    // No other output may pay to any address other than change to buyerAddress
    for (const out of decodedOutputs) {
      if (out.address !== scriptAddress && out.address !== buyerAddress) {
        return mismatch("ESCROW_LOCK transaction contains an unexpected output to a third-party address.");
      }
    }

    const scriptOut = scriptOutputs[0];
    if (scriptOut.coin !== lockedAmountLovelace) {
      return mismatch(
        `Escrow script output lovelace (${scriptOut.coin.toString()}) does not match stored locked amount (${lockedAmountLovelace.toString()}).`,
      );
    }
    if (scriptOut.multiasset !== undefined && scriptOut.multiasset.size > 0) {
      return mismatch("Escrow script output must contain lovelace only.");
    }

    if (!scriptOut.datum || scriptOut.datum.kind() !== cst.DatumKind.InlineData) {
      return mismatch("Escrow script output is missing an inline datum.");
    }
    const inlineData = scriptOut.datum.asInlineData();
    if (!inlineData) {
      return mismatch("Failed to decode inline datum on escrow script output.");
    }
    const datumFields = parseEscrowInlineDatum(inlineData);
    if (!datumFields) {
      return mismatch("Inline datum does not match DATUM_SPEC.md Constr 0 (5 fields) shape.");
    }

    const expectedCommitment = computeActionCommitment(action.action_hash, action.commitment_salt);
    if (datumFields.buyer !== ownerKeyHash) {
      return mismatch("Inline datum buyer key hash does not match registered owner_key_hash.");
    }
    if (datumFields.supplier !== supplierKeyHash) {
      return mismatch("Inline datum supplier key hash does not match stored payee_address.");
    }
    if (datumFields.lockedAmount !== lockedAmountLovelace) {
      return mismatch("Inline datum locked_amount does not match stored escrow_amount_tada.");
    }
    if (datumFields.refundDeadline !== refundDeadlineMs) {
      return mismatch("Inline datum refund_deadline does not match stored refund_deadline.");
    }
    if (datumFields.actionCommitment !== expectedCommitment) {
      return mismatch("Inline datum action_commitment does not match recomputed commitment.");
    }

    return { ok: true, txHash };
  }

  // ESCROW_RELEASE or ESCROW_REFUND
  const lockRecord = await deps.db.getLockTransactionByProcurementId(action.procurement_id);
  if (!lockRecord || lockRecord.escrow_utxo_ref === null) {
    return mismatch("No stored lock transaction / escrow_utxo_ref found for procurement.");
  }
  if (lockRecord.settled === true) {
    return mismatch("Escrow UTxO is already marked settled.");
  }
  const utxoMatch = UTXO_REF_RE.exec(lockRecord.escrow_utxo_ref);
  if (!utxoMatch) {
    return mismatch("Stored escrow_utxo_ref is malformed.");
  }
  const expectedEscrowRef = lockRecord.escrow_utxo_ref.toLowerCase();

  // Escrow UTxO must be a real spent input
  const sortedInputs = canonicalSortInputs(body.inputs().values());
  const escrowSortedIndex = sortedInputs.findIndex((inp) => inp.ref === expectedEscrowRef);
  if (escrowSortedIndex === -1) {
    return mismatch(`Transaction inputs do not spend stored escrow UTxO "${expectedEscrowRef}".`);
  }

  // Collateral must be present and distinct from the escrow UTxO
  if (collateralInputs.length === 0) {
    return mismatch("Settlement transaction is missing collateral input.");
  }
  for (const col of collateralInputs) {
    const colRef = `${String(col.transactionId()).toLowerCase()}#${String(col.index())}`;
    if (colRef === expectedEscrowRef) {
      return mismatch("Collateral input must not be the escrow UTxO.");
    }
  }

  // Exactly one Plutus spend redeemer targeting the escrow input (no extra script inputs)
  if (redeemers.length !== 1) {
    return mismatch(`Expected exactly 1 Plutus redeemer; found ${String(redeemers.length)}.`);
  }
  const redeemer = redeemers[0];
  if (redeemer.tag() !== cst.RedeemerTag.Spend) {
    return mismatch("Plutus redeemer tag is not Spend.");
  }
  if (Number(redeemer.index()) !== escrowSortedIndex) {
    return mismatch("Plutus spend redeemer does not target the stored escrow input index.");
  }

  const expectedRedeemerAlt = action.action_type === "ESCROW_RELEASE" ? 0n : 1n;
  if (!isEmptyConstrAlternative(redeemer.data(), expectedRedeemerAlt)) {
    return mismatch(
      `Plutus redeemer does not match ${action.action_type === "ESCROW_RELEASE" ? "Release (Constr 0)" : "Refund (Constr 1)"}.`,
    );
  }

  // Buyer key hash must be in required_signers
  const requiredSigners = (body.requiredSigners()?.values() ?? []).map((h) => String(h.value()).toLowerCase());
  if (!requiredSigners.includes(ownerKeyHash)) {
    return mismatch("Owner key hash is missing from transaction required_signers.");
  }

  if (action.action_type === "ESCROW_RELEASE") {
    // Only supplier output and buyer change output are allowed
    let paidToSupplier = 0n;
    for (const out of decodedOutputs) {
      if (out.address !== supplierAddress && out.address !== buyerAddress) {
        return mismatch("ESCROW_RELEASE transaction contains an unexpected output to a third-party address.");
      }
      if (out.address === supplierAddress) {
        paidToSupplier += out.coin;
      }
    }
    if (paidToSupplier < lockedAmountLovelace) {
      return mismatch(
        `Release payout to supplier (${paidToSupplier.toString()} lovelace) is less than stored locked amount (${lockedAmountLovelace.toString()} lovelace).`,
      );
    }
    return { ok: true, txHash };
  }

  // ESCROW_REFUND
  const startSlot = body.validityStartInterval();
  if (startSlot === undefined) {
    return mismatch("ESCROW_REFUND transaction is missing validity_start_interval.");
  }
  const startUnixMs = BigInt(slotToBeginUnixTime(Number(startSlot), SLOT_CONFIG_NETWORK.preprod));
  if (startUnixMs <= refundDeadlineMs) {
    return mismatch(
      `ESCROW_REFUND validity start (${startUnixMs.toString()} ms) is not strictly after refund_deadline (${refundDeadlineMs.toString()} ms).`,
    );
  }

  // Only buyer output(s) allowed on refund
  let paidToBuyer = 0n;
  for (const out of decodedOutputs) {
    if (out.address !== buyerAddress) {
      return mismatch("ESCROW_REFUND transaction contains an output to a non-buyer address.");
    }
    paidToBuyer += out.coin;
  }
  if (paidToBuyer < lockedAmountLovelace) {
    return mismatch(
      `Refund payout to buyer (${paidToBuyer.toString()} lovelace) is less than stored locked amount (${lockedAmountLovelace.toString()} lovelace).`,
    );
  }

  return { ok: true, txHash };
}

/**
 * Submits a signed Cardano Preprod transaction through the injected chain-data provider
 * and returns its transaction hash.
 *
 * IMPORTANT: `submitTx` intentionally performs NO policy or action checks.
 * Callers (`POST /api/actions/execute`) MUST call `inspectSignedTx(signedTx, actionId, deps)`
 * and confirm `{ ok: true }` before calling `submitTx`.
 */
export async function submitTx(
  signedTx: string,
  deps: SubmitTxDeps,
): Promise<SubmitTxResult> {
  const tx = decodeCstTransaction(signedTx);
  if (!tx) {
    throw new Error("submitTx refused: signedTx is not valid CBOR hex.");
  }
  const expectedTxHash = String(tx.getId()).toLowerCase();
  const submittedHash = await deps.submitter.submitTx(signedTx.trim());
  const normalizedSubmitted =
    typeof submittedHash === "string" && HEX_32_BYTES_RE.test(submittedHash.trim().toLowerCase())
      ? submittedHash.trim().toLowerCase()
      : expectedTxHash;

  return { txHash: normalizedSubmitted };
}
