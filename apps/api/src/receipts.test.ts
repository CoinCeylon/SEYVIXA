// Deterministic unit & integration tests for DV2:
//   - T8.1 `generateReceipt(db, ownerId, procurementId, view, deps)` (`full` and `verification` views)
//   - T8.6 `GET /api/receipts/:id/verify`
//   - P0-7 tamper detection + schema (`receipt.v0.schema.json`) compatibility

import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";
import { actionHash, canonicalize } from "@seyvixa/shared";
import { computeActionCommitment } from "@seyvixa/chain";
import {
  encodeEscrowInlineDatumCbor,
  extractTestnetPaymentKeyHash,
  type ChainTxDetails,
  type VerifierChainReader,
} from "@seyvixa/verifier/chain-reader";
import { verifyReceipt } from "@seyvixa/verifier/verify";
import { validateReceiptV0 } from "../../../schemas/validate-receipt-v0.mjs";
import { tamperReceiptObject } from "../../../tools/verifier/tamper/tamper-receipt.ts";
import { buildApp } from "./app.ts";
import type { Queryable } from "./agent-auth.ts";
import { ReceiptGenerationError, ensureSettlementReceipts, generateReceipt } from "./receipts.ts";
import { publicKeyFromCoseKey } from "./wallet-registration.ts";

const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "22222222-2222-4222-8222-222222222222";
const PROCUREMENT_A = "33333333-3333-4333-8333-333333333333";
const SUPPLIER_ID = "44444444-4444-4444-8444-444444444444";
const LOCK_ACTION_ID = "55555555-5555-4555-8555-555555555555";
const FULL_RECEIPT_ID = "66666666-6666-4666-8666-666666666666";
const VERIF_RECEIPT_ID = "77777777-7777-4777-8777-777777777777";
const OTHER_OWNER_RECEIPT_ID = "88888888-8888-4888-8888-888888888888";

const SUPPLIER_ADDR = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const SCRIPT_ADDR =
  "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg";
const SUPPLIER_KEY_HASH = extractTestnetPaymentKeyHash(SUPPLIER_ADDR)!;

const LOCK_TX_ID = "cc".repeat(32);
const RELEASE_TX_ID = "dd".repeat(32);
const REFUND_TX_ID = "ee".repeat(32);
const COMMITMENT_SALT = "bb".repeat(32);
// Preprod slot strictly after 2026-12-03T12:00:00.000Z (140616000n)
const DEADLINE_AFTER_SLOT = 140_616_060n;

function makeEphemeralReceiptSigningKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const rawPub = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  const fingerprint = createHash("sha256").update(rawPub).digest("hex");
  const kid = fingerprint.slice(0, 16);
  const pkcs8Base64Url = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url");
  const publicKeyDoc = {
    algorithm: "Ed25519",
    kid,
    fingerprint,
    public_key_hex: rawPub.toString("hex"),
    public_key_base64url: rawPub.toString("base64url"),
  };
  return { pkcs8Base64Url, fingerprint, kid, publicKeyDoc };
}

async function makeOwnerCip30Fixture() {
  const mnemonic = MeshWallet.brew() as string[];
  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words: mnemonic },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  const keyHash = resolvePaymentKeyHash(address).toLowerCase();

  const approvedAction = {
    procurement_id: PROCUREMENT_A,
    owner_id: OWNER_A,
    supplier_id: SUPPLIER_ID,
    payee_address: SUPPLIER_ADDR,
    items: [{ description: "Confidential linen order", quantity: 12 }],
    total_lkr: "45000.00",
    settlement_asset: "tADA" as const,
    escrow_amount_tada: "5.000000",
    escrow_script_address: SCRIPT_ADDR,
    refund_deadline: "2026-12-03T12:00:00.000Z",
    expiry: "2026-11-30T12:30:00.000Z",
    nonce: "dv2-nonce-001",
  };
  const canonicalPayload = canonicalize(approvedAction);
  const computedActionHash = actionHash(approvedAction);
  const approvalPayload = {
    domain: "seyvixa-approval-v1",
    action_hash: computedActionHash,
    nonce: approvedAction.nonce,
    expires_at: approvedAction.expiry,
  };
  const cip30 = await wallet.signData(canonicalize(approvalPayload), address);
  const paymentPubkey = publicKeyFromCoseKey(cip30.key.toLowerCase());
  assert.ok(paymentPubkey, "COSE_Key must yield 32-byte Ed25519 pubkey");

  return {
    address,
    keyHash,
    paymentPubkey,
    approvedAction,
    canonicalPayload,
    computedActionHash,
    approvalSignatureHex: cip30.signature.toLowerCase(),
  };
}

const receiptKey = makeEphemeralReceiptSigningKey();
const ownerFixturePromise = makeOwnerCip30Fixture();

type StoredReceiptEntry = {
  id: string;
  owner_id: string;
  procurement_id: string;
  view: string;
  payload: string;
  signature: string;
  key_id: string;
  created_at: Date;
};

function makeFakeDb(
  ownerFix: Awaited<ReturnType<typeof makeOwnerCip30Fixture>>,
  options: {
    settled?: "released" | "refunded" | "locked";
    omitSettlementChainTx?: boolean;
    commitmentSalt?: string | null;
    paymentKeyHashOverride?: string;
    approvalNonceOverride?: string;
    storedReceipts?: StoredReceiptEntry[];
  } = {},
): { db: Queryable; storedReceipts: StoredReceiptEntry[] } {
  const settled = options.settled ?? "released";
  const storedReceipts = options.storedReceipts ?? [];
  const salt = options.commitmentSalt === undefined ? COMMITMENT_SALT : options.commitmentSalt;

  const db: Queryable = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes("SELECT id FROM users WHERE id = $1")) {
        return params[0] === OWNER_A ? { rows: [{ id: OWNER_A }] } : { rows: [] };
      }
      if (sql.includes("FROM procurements p JOIN users u")) {
        const [pid, oid] = params as [string, string];
        if (pid === PROCUREMENT_A && oid === OWNER_A) {
          return {
            rows: [
              {
                id: PROCUREMENT_A,
                owner_address: ownerFix.address,
                payment_pubkey: ownerFix.paymentPubkey,
                payment_key_hash: options.paymentKeyHashOverride ?? ownerFix.keyHash,
              },
            ],
          };
        }
        return { rows: [] };
      }
      if (sql.includes("action_type = 'ESCROW_LOCK' AND status = 'SUCCEEDED'")) {
        return {
          rows: [
            {
              id: LOCK_ACTION_ID,
              canonical_payload: ownerFix.canonicalPayload,
              action_hash: ownerFix.computedActionHash,
              commitment_salt: salt,
              external_ref: LOCK_TX_ID,
            },
          ],
        };
      }
      if (sql.includes("FROM approvals")) {
        return {
          rows: [
            {
              nonce: options.approvalNonceOverride ?? ownerFix.approvedAction.nonce,
              expires_at: new Date(ownerFix.approvedAction.expiry),
              signature: ownerFix.approvalSignatureHex,
            },
          ],
        };
      }
      if (sql.includes("FROM chain_transactions") && sql.includes("kind = 'ESCROW_LOCK'")) {
        return {
          rows: [
            {
              kind: "ESCROW_LOCK",
              tx_hash: LOCK_TX_ID,
              escrow_utxo_ref: `${LOCK_TX_ID}#0`,
              status: "CONFIRMED",
            },
          ],
        };
      }
      if (sql.includes("FROM chain_transactions") && sql.includes("kind = $2")) {
        if (options.omitSettlementChainTx) return { rows: [] };
        const [txHash, kind] = params as [string, string];
        return {
          rows: [
            {
              kind,
              tx_hash: txHash,
              escrow_utxo_ref: null,
              status: "CONFIRMED",
            },
          ],
        };
      }
      if (sql.includes("action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')")) {
        if (settled === "released") {
          return { rows: [{ action_type: "ESCROW_RELEASE", external_ref: RELEASE_TX_ID }] };
        }
        if (settled === "refunded") {
          return { rows: [{ action_type: "ESCROW_REFUND", external_ref: REFUND_TX_ID }] };
        }
        return { rows: [] };
      }
      if (sql.includes("FROM policy_events e")) {
        return {
          rows: [
            {
              agent_name: "procurement-agent",
              action: "FILE_READ",
              decision: "DENY",
              resource: "confidential-payroll.csv",
              reason_code: "RESOURCE_OUT_OF_SCOPE",
            },
            {
              agent_name: "procurement-agent",
              action: "PROPOSE_PURCHASE",
              decision: "APPROVAL_REQUIRED",
              resource: "quotes/secret-supplier-quote",
              reason_code: "APPROVAL_REQUIRED",
            },
            {
              agent_name: null,
              action: "APPROVAL_SUBMIT",
              decision: "ALLOW",
              resource: `actions/${LOCK_ACTION_ID}`,
              reason_code: "ALLOW",
            },
          ],
        };
      }
      if (sql.includes("FROM challenges") && sql.includes("purpose = 'midnight_proof'")) {
        return { rows: [] };
      }
      if (sql.includes("INSERT INTO receipts")) {
        const [id, oid, pid, view, payload, signature, keyId, createdAt] = params as [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          Date,
        ];
        if (pid === PROCUREMENT_A && oid === OWNER_A) {
          storedReceipts.push({
            id,
            owner_id: oid,
            procurement_id: pid,
            view,
            payload,
            signature,
            key_id: keyId,
            created_at: createdAt,
          });
          return { rows: [{ id }] };
        }
        return { rows: [] };
      }
      if (sql.includes("FROM receipts r") && sql.includes("r.view = $3")) {
        const [oid, pid, view] = params as [string, string, string];
        const matches = storedReceipts.filter(
          (r) => r.owner_id === oid && r.procurement_id === pid && r.view === view,
        );
        const latest = matches.at(-1);
        return { rows: latest ? [latest] : [] };
      }
      if (sql.includes("FROM receipts r")) {
        const [rid, oid] = params as [string, string];
        const found = storedReceipts.find((r) => r.id === rid && r.owner_id === oid);
        return { rows: found ? [found] : [] };
      }
      return { rows: [] };
    },
  };

  return { db, storedReceipts };
}

function makeConfirmedChainReader(
  ownerFix: Awaited<ReturnType<typeof makeOwnerCip30Fixture>>,
): VerifierChainReader {
  const commitment = computeActionCommitment(ownerFix.computedActionHash, COMMITMENT_SALT);
  const inlineDatumHex = encodeEscrowInlineDatumCbor({
    buyer: ownerFix.keyHash,
    supplier: SUPPLIER_KEY_HASH,
    lockedAmountLovelace: 5_000_000n,
    refundDeadlineMs: BigInt(Date.parse(ownerFix.approvedAction.refund_deadline)),
    actionCommitment: commitment,
  });

  const lockDetails: ChainTxDetails = {
    txHash: LOCK_TX_ID,
    validContract: true,
    invalidBeforeSlot: null,
    inputs: [{ txHash: "11".repeat(32), outputIndex: 0, isSpendInput: true }],
    outputs: [
      {
        address: SCRIPT_ADDR,
        outputIndex: 0,
        lovelace: 5_000_000n,
        inlineDatumHex,
      },
    ],
    requiredSigners: [],
  };

  const releaseDetails: ChainTxDetails = {
    txHash: RELEASE_TX_ID,
    validContract: true,
    invalidBeforeSlot: null,
    inputs: [{ txHash: LOCK_TX_ID, outputIndex: 0, isSpendInput: true }],
    outputs: [
      {
        address: SUPPLIER_ADDR,
        outputIndex: 0,
        lovelace: 5_000_000n,
        inlineDatumHex: null,
      },
    ],
    requiredSigners: [ownerFix.keyHash],
  };

  const refundDetails: ChainTxDetails = {
    txHash: REFUND_TX_ID,
    validContract: true,
    invalidBeforeSlot: DEADLINE_AFTER_SLOT,
    inputs: [{ txHash: LOCK_TX_ID, outputIndex: 0, isSpendInput: true }],
    outputs: [
      {
        address: ownerFix.address,
        outputIndex: 0,
        lovelace: 4_830_000n,
        inlineDatumHex: null,
      },
    ],
    requiredSigners: [ownerFix.keyHash],
    // The verifier now needs the real fee (F6): the buyer gets locked minus fee.
    feeLovelace: 170_000n,
  };

  const confirmedStatus = { status: "confirmed" as const, confirmations: 5, blockHeight: 100 };
  return {
    async getTransaction(txHash: string) {
      if (txHash === LOCK_TX_ID) {
        return { kind: "ok", status: confirmedStatus, details: lockDetails };
      }
      if (txHash === RELEASE_TX_ID) {
        return { kind: "ok", status: confirmedStatus, details: releaseDetails };
      }
      if (txHash === REFUND_TX_ID) {
        return { kind: "ok", status: confirmedStatus, details: refundDetails };
      }
      return { kind: "not_found", status: { status: "not_found" } };
    },
  };
}

describe("DV2 — T8.1 generateReceipt (full & verification views, schema, privacy & tamper P0-7)", () => {
  it("generates schema-valid full and verification receipts that pass all 6 verifier checks (VERIFIED) with kid only and zero business/resource leaks in verification view", async () => {
    const ownerFix = await ownerFixturePromise;
    const { db } = makeFakeDb(ownerFix, { settled: "released" });
    const chainReader = makeConfirmedChainReader(ownerFix);

    const fullReceipt = await generateReceipt(db, OWNER_A, PROCUREMENT_A, "full", {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      now: () => new Date("2026-11-30T12:15:00.000Z"),
      createReceiptId: () => FULL_RECEIPT_ID,
    });

    const verifReceipt = await generateReceipt(db, OWNER_A, PROCUREMENT_A, "verification", {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      now: () => new Date("2026-11-30T12:15:00.000Z"),
      createReceiptId: () => VERIF_RECEIPT_ID,
    });

    // Both views pass receipt.v0.schema.json
    assert.equal(validateReceiptV0(fullReceipt).valid, true);
    assert.equal(validateReceiptV0(verifReceipt).valid, true);

    // Key ID only — never embeds a public key
    for (const r of [fullReceipt, verifReceipt]) {
      assert.equal(r.kid, receiptKey.kid);
      assert.equal("public_key" in r, false);
      assert.equal("publicKey" in r, false);
      assert.equal("jwk" in r, false);
    }

    // Verification view strictly strips business details and resource/agent names
    assert.equal("approved_action" in verifReceipt, false);
    const verifSerialized = JSON.stringify(verifReceipt);
    assert.equal(verifSerialized.includes("Confidential linen order"), false);
    assert.equal(verifSerialized.includes("45000.00"), false);
    assert.equal(verifSerialized.includes("confidential-payroll.csv"), false);
    assert.equal(verifSerialized.includes("secret-supplier-quote"), false);
    assert.equal(verifSerialized.includes("procurement-agent"), false);

    // Both views verify as VERIFIED across all 6 checks (including Check 2 real CIP-30 and Check 4 commitment salt)
    const fullReport = await verifyReceipt(fullReceipt, receiptKey.fingerprint, {
      publicKeyDoc: receiptKey.publicKeyDoc,
      chainReader,
    });
    assert.equal(fullReport.verdict, "VERIFIED");
    assert.equal(fullReport.checks.find((c) => c.check === 4)?.status, "pass");

    const verifReport = await verifyReceipt(verifReceipt, receiptKey.fingerprint, {
      publicKeyDoc: receiptKey.publicKeyDoc,
      chainReader,
    });
    assert.equal(verifReport.verdict, "VERIFIED");
  });

  it("P0-7: tampering with any field, embedding a public key, or using an unknown kid changes verdict to REJECTED", async () => {
    const ownerFix = await ownerFixturePromise;
    const { db } = makeFakeDb(ownerFix, { settled: "released" });
    const chainReader = makeConfirmedChainReader(ownerFix);

    const fullReceipt = await generateReceipt(db, OWNER_A, PROCUREMENT_A, "full", {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      createReceiptId: () => FULL_RECEIPT_ID,
    });

    // All 4 T8.4 tamper script fields -> REJECTED
    for (const field of ["locked_lovelace", "total_lkr", "outcome", "release_tx_id"] as const) {
      const tampered = tamperReceiptObject(fullReceipt, field);
      const rep = await verifyReceipt(tampered, receiptKey.fingerprint, {
        publicKeyDoc: receiptKey.publicKeyDoc,
        chainReader,
      });
      assert.equal(rep.verdict, "REJECTED", `Expected REJECTED when ${field} is tampered`);
    }

    // Tampered commitment_salt and action_hash -> REJECTED
    for (const extraField of ["commitment_salt", "action_hash"] as const) {
      const tampered = { ...structuredClone(fullReceipt), [extraField]: "ff".repeat(32) };
      const rep = await verifyReceipt(tampered, receiptKey.fingerprint, {
        publicKeyDoc: receiptKey.publicKeyDoc,
        chainReader,
      });
      assert.equal(rep.verdict, "REJECTED");
    }

    // Embedded public_key -> REJECTED
    const withEmbeddedKey = { ...structuredClone(fullReceipt), public_key: "aa".repeat(32) };
    const repEmbedded = await verifyReceipt(withEmbeddedKey, receiptKey.fingerprint, {
      publicKeyDoc: receiptKey.publicKeyDoc,
      chainReader,
    });
    assert.equal(repEmbedded.verdict, "REJECTED");

    // Unknown kid -> REJECTED
    const withUnknownKid = { ...structuredClone(fullReceipt), kid: "0000000000000000" };
    const repUnknownKid = await verifyReceipt(withUnknownKid, receiptKey.fingerprint, {
      publicKeyDoc: receiptKey.publicKeyDoc,
      chainReader,
    });
    assert.equal(repUnknownKid.verdict, "REJECTED");
  });

  it("supports locked and refunded outcomes and fails closed on wrong owner, missing salt, mismatched pubkey hash, or missing settlement chain_tx", async () => {
    const ownerFix = await ownerFixturePromise;
    const chainReader = makeConfirmedChainReader(ownerFix);

    // 1. Locked outcome (before settlement) -> schema-valid & VERIFIED
    const { db: dbLocked } = makeFakeDb(ownerFix, { settled: "locked" });
    const lockedReceipt = await generateReceipt(dbLocked, OWNER_A, PROCUREMENT_A, "verification", {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      createReceiptId: () => VERIF_RECEIPT_ID,
    });
    assert.equal((lockedReceipt.chain as { outcome: string }).outcome, "locked");
    assert.equal("release_tx_id" in (lockedReceipt.chain as Record<string, unknown>), false);
    assert.equal("refund_tx_id" in (lockedReceipt.chain as Record<string, unknown>), false);
    const lockedReport = await verifyReceipt(lockedReceipt, receiptKey.fingerprint, {
      publicKeyDoc: receiptKey.publicKeyDoc,
      chainReader,
    });
    assert.equal(lockedReport.verdict, "VERIFIED");

    // 2. Refunded outcome -> schema-valid & VERIFIED
    const { db: dbRefunded } = makeFakeDb(ownerFix, { settled: "refunded" });
    const refundedReceipt = await generateReceipt(dbRefunded, OWNER_A, PROCUREMENT_A, "full", {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      createReceiptId: () => FULL_RECEIPT_ID,
    });
    assert.equal((refundedReceipt.chain as { outcome: string }).outcome, "refunded");
    assert.equal((refundedReceipt.chain as { refund_tx_id: string }).refund_tx_id, REFUND_TX_ID);
    const refundedReport = await verifyReceipt(refundedReceipt, receiptKey.fingerprint, {
      publicKeyDoc: receiptKey.publicKeyDoc,
      chainReader,
    });
    assert.equal(refundedReport.verdict, "VERIFIED");

    // 3. Fail-closed checks in generateReceipt
    await assert.rejects(
      () =>
        generateReceipt(dbLocked, OWNER_B, PROCUREMENT_A, "verification", {
          receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
          expectedFingerprint: receiptKey.fingerprint,
        }),
      (err: unknown) => err instanceof ReceiptGenerationError && err.code === "NOT_FOUND",
    );

    const { db: dbNoSalt } = makeFakeDb(ownerFix, { commitmentSalt: null });
    await assert.rejects(
      () =>
        generateReceipt(dbNoSalt, OWNER_A, PROCUREMENT_A, "verification", {
          receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
          expectedFingerprint: receiptKey.fingerprint,
        }),
      (err: unknown) => err instanceof ReceiptGenerationError && err.code === "RECEIPT_PREREQUISITES_MISSING",
    );

    const { db: dbBadKeyHash } = makeFakeDb(ownerFix, { paymentKeyHashOverride: "ff".repeat(28) });
    await assert.rejects(
      () =>
        generateReceipt(dbBadKeyHash, OWNER_A, PROCUREMENT_A, "verification", {
          receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
          expectedFingerprint: receiptKey.fingerprint,
        }),
      (err: unknown) => err instanceof ReceiptGenerationError && err.code === "RECEIPT_PREREQUISITES_MISSING",
    );

    const { db: dbBadNonce } = makeFakeDb(ownerFix, { approvalNonceOverride: "wrong-nonce" });
    await assert.rejects(
      () =>
        generateReceipt(dbBadNonce, OWNER_A, PROCUREMENT_A, "verification", {
          receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
          expectedFingerprint: receiptKey.fingerprint,
        }),
      (err: unknown) => err instanceof ReceiptGenerationError && err.code === "RECEIPT_PREREQUISITES_MISSING",
    );

    const { db: dbNoSettleChain } = makeFakeDb(ownerFix, {
      settled: "released",
      omitSettlementChainTx: true,
    });
    await assert.rejects(
      () =>
        generateReceipt(dbNoSettleChain, OWNER_A, PROCUREMENT_A, "verification", {
          receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
          expectedFingerprint: receiptKey.fingerprint,
        }),
      (err: unknown) => err instanceof ReceiptGenerationError && err.code === "RECEIPT_PREREQUISITES_MISSING",
    );
  });
});

describe("DV2 — T8.6 GET /api/receipts/:id/verify route", () => {
  it("enforces owner scope (404 on unknown/other owner), returns VERIFIED when valid, UNVERIFIABLE when chain API is down, and uses configured fingerprint", async () => {
    const ownerFix = await ownerFixturePromise;
    const { db, storedReceipts } = makeFakeDb(ownerFix, { settled: "released" });
    const chainReader = makeConfirmedChainReader(ownerFix);

    await generateReceipt(db, OWNER_A, PROCUREMENT_A, "verification", {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      createReceiptId: () => VERIF_RECEIPT_ID,
    });

    // Seed another owner's receipt to test D27 owner scoping
    storedReceipts.push({
      ...storedReceipts[0]!,
      id: OTHER_OWNER_RECEIPT_ID,
      owner_id: OWNER_B,
    });

    const loginCookie = async (app: ReturnType<typeof buildApp>) => {
      const r = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { login: "owner@example.com", password: "test-password-123" },
      });
      assert.equal(r.statusCode, 200);
      return (r.headers["set-cookie"] as string).split(";")[0];
    };

    // 1. Valid configured fingerprint + live chainReader -> VERIFIED; other owner -> 404; unauth -> 401
    const appOk = buildApp({
      db,
      ownerId: OWNER_A,
      ownerLogin: { login: "owner@example.com", password: "test-password-123" },
      integrityKey: "test-integrity-key",
      logger: false,
      receiptVerify: {
        trustedFingerprint: receiptKey.fingerprint,
        verifyDeps: {
          publicKeyDoc: receiptKey.publicKeyDoc,
          chainReader,
        },
      },
    });

    const unauth = await appOk.inject({ method: "GET", url: `/api/receipts/${VERIF_RECEIPT_ID}/verify` });
    assert.equal(unauth.statusCode, 401);

    const cookie = await loginCookie(appOk);

    const otherOwnerRes = await appOk.inject({
      method: "GET",
      url: `/api/receipts/${OTHER_OWNER_RECEIPT_ID}/verify`,
      headers: { cookie },
    });
    assert.equal(otherOwnerRes.statusCode, 404);

    const okRes = await appOk.inject({
      method: "GET",
      url: `/api/receipts/${VERIF_RECEIPT_ID}/verify`,
      headers: { cookie },
    });
    assert.equal(okRes.statusCode, 200);
    const okJson = okRes.json() as {
      verdict: string;
      verification_receipt: Record<string, unknown> | null;
      verification_breakdown: {
        offline_checks: Array<{ check: number }>;
        online_chain_checks: Array<{ check: number }>;
        midnight_checks: Array<{ check: number }>;
      };
    };
    assert.equal(okJson.verdict, "VERIFIED");
    assert.ok(okJson.verification_receipt, "verification view returns downloadable signed receipt JSON");
    assert.equal("approved_action" in okJson.verification_receipt, false);
    assert.deepEqual(
      okJson.verification_breakdown.offline_checks.map((c) => c.check),
      [1, 2],
    );
    assert.deepEqual(
      okJson.verification_breakdown.online_chain_checks.map((c) => c.check),
      [3, 4, 5],
    );
    assert.deepEqual(
      okJson.verification_breakdown.midnight_checks.map((c) => c.check),
      [6],
    );

    // Idempotent ensureSettlementReceipts creates verification + full once and never duplicates on retry
    const { db: idemDb, storedReceipts: idemRows } = makeFakeDb(ownerFix, { settled: "released" });
    let nextId = 0;
    const ids = [VERIF_RECEIPT_ID, FULL_RECEIPT_ID];
    const first = await ensureSettlementReceipts(idemDb, OWNER_A, PROCUREMENT_A, {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      createReceiptId: () => ids[nextId++]!,
      now: () => new Date("2026-12-01T12:00:00.000Z"),
    });
    assert.equal(first.verification.created, true);
    assert.equal(first.full.created, true);
    assert.equal(idemRows.length, 2);

    const second = await ensureSettlementReceipts(idemDb, OWNER_A, PROCUREMENT_A, {
      receiptSigningPrivateKey: receiptKey.pkcs8Base64Url,
      expectedFingerprint: receiptKey.fingerprint,
      now: () => new Date("2026-12-01T12:05:00.000Z"),
    });
    assert.equal(second.verification.created, false);
    assert.equal(second.full.created, false);
    assert.equal(second.verification.receipt_id, first.verification.receipt_id);
    assert.equal(second.full.receipt_id, first.full.receipt_id);
    assert.equal(idemRows.length, 2, "must never insert duplicate receipts on retry");

    // Reject query-string fingerprint override attempts -> 400
    const queryInjectRes = await appOk.inject({
      method: "GET",
      url: `/api/receipts/${VERIF_RECEIPT_ID}/verify?trusted_fingerprint=${"00".repeat(32)}`,
      headers: { cookie },
    });
    assert.equal(queryInjectRes.statusCode, 400);

    // Tampered DB row key_id vs payload.kid -> REJECTED
    const tamperedRowId = "99999999-9999-4999-8999-999999999999";
    storedReceipts.push({
      ...storedReceipts[0]!,
      id: tamperedRowId,
      key_id: "0000000000000000",
    });
    const tamperedRowRes = await appOk.inject({
      method: "GET",
      url: `/api/receipts/${tamperedRowId}/verify`,
      headers: { cookie },
    });
    assert.equal(tamperedRowRes.statusCode, 200);
    assert.equal((tamperedRowRes.json() as { verdict: string }).verdict, "REJECTED");

    await appOk.close();

    // 2. Chain API down -> UNVERIFIABLE (never VERIFIED)
    const appDown = buildApp({
      db,
      ownerId: OWNER_A,
      ownerLogin: { login: "owner@example.com", password: "test-password-123" },
      integrityKey: "test-integrity-key",
      logger: false,
      receiptVerify: {
        trustedFingerprint: receiptKey.fingerprint,
        verifyDeps: {
          publicKeyDoc: receiptKey.publicKeyDoc,
          chainReader: {
            async getTransaction() {
              return { kind: "unverifiable", reason: "Blockfrost API unreachable." };
            },
          },
        },
      },
    });
    const cookieDown = await loginCookie(appDown);
    const downRes = await appDown.inject({
      method: "GET",
      url: `/api/receipts/${VERIF_RECEIPT_ID}/verify`,
      headers: { cookie: cookieDown },
    });
    assert.equal(downRes.statusCode, 200);
    assert.equal((downRes.json() as { verdict: string }).verdict, "UNVERIFIABLE");
    await appDown.close();

    // 3. Configured fingerprint mismatch -> REJECTED (proves server's configured fingerprint is used)
    const wrongKey = makeEphemeralReceiptSigningKey();
    const appWrongFp = buildApp({
      db,
      ownerId: OWNER_A,
      ownerLogin: { login: "owner@example.com", password: "test-password-123" },
      integrityKey: "test-integrity-key",
      logger: false,
      receiptVerify: {
        trustedFingerprint: wrongKey.fingerprint,
        verifyDeps: {
          publicKeyDoc: receiptKey.publicKeyDoc,
          chainReader,
        },
      },
    });
    const cookieWrongFp = await loginCookie(appWrongFp);
    const wrongFpRes = await appWrongFp.inject({
      method: "GET",
      url: `/api/receipts/${VERIF_RECEIPT_ID}/verify`,
      headers: { cookie: cookieWrongFp },
    });
    assert.equal(wrongFpRes.statusCode, 200);
    assert.equal((wrongFpRes.json() as { verdict: string }).verdict, "REJECTED");
    await appWrongFp.close();
  });
});
