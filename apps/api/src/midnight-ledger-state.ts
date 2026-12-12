// Structured validation of the Midnight eligibility contract ledger state (replaces string-inclusion matching).
//
// The deployed contract `contracts/midnight/eligibility/supplier_eligibility.compact` exposes three public
// ledger cells (all `Bytes<32>`): `allowlisted_issuer_ref`, `last_verified_supplier`, `last_challenge_nonce`.
//
// Honest limits (do not overstate):
// - The Preview indexer returns the contract state as an opaque serialized hex string. Reading named ledger
//   fields from it exactly requires the compiled contract's `ledger()` decoder from `@midnight-ntwrk/compact-runtime`.
//   That SDK/compiled artifact is NOT a dependency of this API, so this module accepts an injected decoder and
//   otherwise FAILS CLOSED (`VERIFICATION_INCOMPLETE`) on opaque hex.
// - The previous behaviour (substring search over the serialized state) can only be re-enabled explicitly with
//   `allowLegacyOpaqueSubstringScan`, and the result is then labelled `decoding: "legacy_opaque_substring"`.

export type MidnightVerificationOutcome =
  | "PROOF_VERIFIED"
  | "PROOF_INVALID"
  | "ISSUER_UNTRUSTED"
  | "CREDENTIAL_EXPIRED"
  | "REVOCATION_UNAVAILABLE"
  | "VERIFICATION_INCOMPLETE";

export type LedgerDecoding = "structured_object" | "sdk_decoder" | "legacy_opaque_substring";

export interface EligibilityLedgerFields {
  readonly last_verified_supplier: string;
  readonly last_challenge_nonce: string;
  readonly allowlisted_issuer_ref?: string;
}

/** Injected decoder built from the compiled contract (`ledger(stateHex)`). May throw on malformed state. */
export type EligibilityLedgerDecoder = (serializedStateHex: string) => EligibilityLedgerFields;

export type LedgerBindingResult =
  | { readonly ok: true; readonly decoding: LedgerDecoding }
  | {
      readonly ok: false;
      readonly outcome: Extract<MidnightVerificationOutcome, "PROOF_INVALID" | "VERIFICATION_INCOMPLETE">;
      readonly code:
        | "EXPECTED_INPUT_INVALID"
        | "STATE_MALFORMED"
        | "STATE_OPAQUE_NO_DECODER"
        | "FIELD_MISSING"
        | "FIELD_INVALID"
        | "SUPPLIER_MISMATCH"
        | "NONCE_MISMATCH"
        | "ISSUER_REF_MISMATCH"
        | "DECODER_FAILED";
      readonly reason: string;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_64_RE = /^[0-9a-f]{64}$/i;
const HEX_EVEN_RE = /^(?:[0-9a-f]{2})+$/i;

function stripHexPrefix(v: string): string {
  return v.startsWith("0x") || v.startsWith("0X") ? v.slice(2) : v;
}

/** The set of exact encodings by which a supplier UUID may appear in the ledger cell. Exact equality only. */
export function acceptedSupplierEncodings(supplierId: string): ReadonlySet<string> | null {
  if (!UUID_RE.test(supplierId)) return null;
  const dashed = supplierId.toLowerCase();
  const uuid32 = dashed.replace(/-/g, "");
  return new Set<string>([
    dashed, //                                   canonical text form
    uuid32, //                                   16-byte form
    `${uuid32}${"00".repeat(16)}`, //            deploy-preview.mjs `uuidToBytes32` (16 bytes + 16 zero bytes)
    Buffer.from(supplierId, "utf8").toString("hex").toLowerCase(), // legacy utf8-hex of the dashed text
  ]);
}

function normaliseField(v: unknown): string | null {
  if (typeof v !== "string") return null;
  return stripHexPrefix(v.trim()).toLowerCase();
}

function compareFields(
  fields: Partial<Record<keyof EligibilityLedgerFields, unknown>>,
  expected: { supplierId: string; challengeNonce: string; allowlistedIssuerRef?: string },
  decoding: LedgerDecoding,
): LedgerBindingResult {
  const supplierAccepted = acceptedSupplierEncodings(expected.supplierId);
  if (!supplierAccepted || !HEX_64_RE.test(expected.challengeNonce)) {
    return {
      ok: false,
      outcome: "PROOF_INVALID",
      code: "EXPECTED_INPUT_INVALID",
      reason: "Expected supplier_id must be a UUID and challenge_nonce must be 64-hex.",
    };
  }
  if (fields.last_verified_supplier === undefined || fields.last_challenge_nonce === undefined) {
    return {
      ok: false,
      outcome: "PROOF_INVALID",
      code: "FIELD_MISSING",
      reason: "Ledger state is missing last_verified_supplier and/or last_challenge_nonce.",
    };
  }
  const gotSupplier = normaliseField(fields.last_verified_supplier);
  const gotNonce = normaliseField(fields.last_challenge_nonce);
  if (gotSupplier === null || gotNonce === null || gotSupplier.length === 0 || !HEX_64_RE.test(gotNonce)) {
    return {
      ok: false,
      outcome: "PROOF_INVALID",
      code: "FIELD_INVALID",
      reason: "Ledger fields must be strings; last_challenge_nonce must be exactly 64-hex.",
    };
  }
  if (!supplierAccepted.has(gotSupplier)) {
    return {
      ok: false,
      outcome: "PROOF_INVALID",
      code: "SUPPLIER_MISMATCH",
      reason: "last_verified_supplier does not equal the expected supplier_id.",
    };
  }
  if (gotNonce !== expected.challengeNonce.toLowerCase()) {
    return {
      ok: false,
      outcome: "PROOF_INVALID",
      code: "NONCE_MISMATCH",
      reason: "last_challenge_nonce does not equal the active single-use challenge nonce.",
    };
  }
  if (expected.allowlistedIssuerRef !== undefined) {
    // A pinned issuer reference with no such field in the decoded state fails closed (never skipped).
    if (fields.allowlisted_issuer_ref === undefined) {
      return {
        ok: false,
        outcome: "PROOF_INVALID",
        code: "FIELD_MISSING",
        reason: "An issuer reference is pinned but the ledger state has no allowlisted_issuer_ref.",
      };
    }
    const gotIssuer = normaliseField(fields.allowlisted_issuer_ref);
    if (gotIssuer !== expected.allowlistedIssuerRef.toLowerCase()) {
      return {
        ok: false,
        outcome: "PROOF_INVALID",
        code: "ISSUER_REF_MISMATCH",
        reason: "allowlisted_issuer_ref does not equal the configured issuer reference.",
      };
    }
  }
  return { ok: true, decoding };
}

export interface LedgerBindingOptions {
  readonly decoder?: EligibilityLedgerDecoder;
  /** Explicit, degraded opt-in to the pre-hardening substring behaviour. Never the default. */
  readonly allowLegacyOpaqueSubstringScan?: boolean;
  /** Hex of the on-chain `allowlisted_issuer_ref` (Bytes<32>), when the operator pins it. */
  readonly allowlistedIssuerRefHex?: string;
}

/** Validates that the ledger state at the verified transaction binds exactly this supplier and challenge nonce. */
export function checkEligibilityLedgerBinding(
  state: unknown,
  expected: { readonly supplierId: string; readonly challengeNonce: string },
  options: LedgerBindingOptions = {},
): LedgerBindingResult {
  const exp = {
    supplierId: expected.supplierId,
    challengeNonce: expected.challengeNonce,
    ...(options.allowlistedIssuerRefHex !== undefined ? { allowlistedIssuerRef: options.allowlistedIssuerRefHex } : {}),
  };

  if (state !== null && typeof state === "object" && !Array.isArray(state)) {
    return compareFields(state as Record<string, unknown>, exp, "structured_object");
  }

  if (typeof state === "string") {
    const hex = stripHexPrefix(state.trim());
    if (options.decoder) {
      if (!HEX_EVEN_RE.test(hex)) {
        return { ok: false, outcome: "PROOF_INVALID", code: "STATE_MALFORMED", reason: "Serialized state is not valid hex." };
      }
      let decoded: EligibilityLedgerFields;
      try {
        decoded = options.decoder(hex);
      } catch {
        return { ok: false, outcome: "PROOF_INVALID", code: "DECODER_FAILED", reason: "Ledger decoder rejected the serialized state." };
      }
      return compareFields(decoded as unknown as Record<string, unknown>, exp, "sdk_decoder");
    }
    if (options.allowLegacyOpaqueSubstringScan === true) {
      if (!HEX_EVEN_RE.test(hex)) {
        return { ok: false, outcome: "PROOF_INVALID", code: "STATE_MALFORMED", reason: "Serialized state is not valid hex." };
      }
      const accepted = acceptedSupplierEncodings(expected.supplierId);
      if (!accepted || !HEX_64_RE.test(expected.challengeNonce)) {
        return {
          ok: false,
          outcome: "PROOF_INVALID",
          code: "EXPECTED_INPUT_INVALID",
          reason: "Expected supplier_id must be a UUID and challenge_nonce must be 64-hex.",
        };
      }
      const lower = hex.toLowerCase();
      const hasSupplier = [...accepted].some((enc) => /^[0-9a-f]+$/.test(enc) && lower.includes(enc));
      const hasNonce = lower.includes(expected.challengeNonce.toLowerCase());
      if (!hasSupplier || !hasNonce) {
        return {
          ok: false,
          outcome: "PROOF_INVALID",
          code: "SUPPLIER_MISMATCH",
          reason: "Serialized state does not contain both the supplier and the challenge nonce (legacy scan).",
        };
      }
      return { ok: true, decoding: "legacy_opaque_substring" };
    }
    return {
      ok: false,
      outcome: "VERIFICATION_INCOMPLETE",
      code: "STATE_OPAQUE_NO_DECODER",
      reason:
        "Contract state is opaque serialized hex and no compiled-contract ledger decoder is configured; exact field binding cannot be established (fail closed).",
    };
  }

  return { ok: false, outcome: "PROOF_INVALID", code: "STATE_MALFORMED", reason: "Contract state is neither an object nor a serialized hex string." };
}
