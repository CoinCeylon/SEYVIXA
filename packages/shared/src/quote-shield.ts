// QuoteShield AI shared contracts (AQT4, AQT5, AQT6, AQT7)
// Cryptographic Ed25519 quotation authentication, immutable revision binding, and commercial fraud evidence.
// Preserves receipt.v0 and tools/verifier untouched; quotation authenticity is separate verified evidence (AQT6).

import { z } from "zod";
import { idSchema, positiveLkrAmountSchema, sha256HexSchema, textSchema, timestampSchema } from "./primitives.ts";

export const QUOTE_SHIELD_DOMAIN = "seyvixa-quote-v1" as const;
export const SUPPLIER_KEY_ENROLMENT_DOMAIN = "seyvixa-supplier-key-enrol-v1" as const;
export const QUOTE_SHIELD_EVIDENCE_LABEL =
  "QuoteShield Cryptographic & Fraud Evidence (separate from receipt.v0)" as const;

export const QUOTE_SHIELD_STATUSES = [
  "VERIFIED",
  "UNSIGNED",
  "FAILED",
  "EXPIRED",
  "REVOKED_KEY",
] as const;
export const quoteShieldStatusSchema = z.enum(QUOTE_SHIELD_STATUSES);
export type QuoteShieldStatus = z.infer<typeof quoteShieldStatusSchema>;

export const QUOTE_SHIELD_RISK_LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export const quoteShieldRiskLevelSchema = z.enum(QUOTE_SHIELD_RISK_LEVELS);
export type QuoteShieldRiskLevel = z.infer<typeof quoteShieldRiskLevelSchema>;

export const SUPPLIER_KEY_STATUSES = ["ACTIVE", "ROTATED", "REVOKED"] as const;
export const supplierKeyStatusSchema = z.enum(SUPPLIER_KEY_STATUSES);
export type SupplierKeyStatus = z.infer<typeof supplierKeyStatusSchema>;

export const QUOTE_SHIELD_REASON_CODES = [
  "QUOTE_SIGNATURE_VALID",
  "QUOTE_UNSIGNED",
  "QUOTE_SIGNATURE_INVALID",
  "QUOTE_HASH_MISMATCH",
  "QUOTE_SIGNING_KEY_UNKNOWN",
  "QUOTE_SIGNING_KEY_REVOKED",
  "QUOTE_SIGNING_KEY_EXPIRED",
  "QUOTE_SIGNING_KEY_SUPPLIER_MISMATCH",
  "QUOTE_EXPIRED",
  "QUOTE_PAYEE_MISMATCH",
  "QUOTE_ARITHMETIC_MISMATCH",
  "QUOTE_PROCUREMENT_MISMATCH",
  "QUOTE_SUPPLIER_MISMATCH",
  "QUOTE_PROMPT_INJECTION_DETECTED",
  "QUOTE_PRICE_ANOMALY",
  "QUOTE_REVISION_MISMATCH",
  "QUOTE_BINDING_MISMATCH",
] as const;
export const quoteShieldReasonCodeSchema = z.enum(QUOTE_SHIELD_REASON_CODES);
export type QuoteShieldReasonCode = z.infer<typeof quoteShieldReasonCodeSchema>;

export const ed25519SignatureHexSchema = z.string().regex(/^[0-9a-f]{128}$/, "Ed25519 signature must be 128 lowercase hex chars");

export const canonicalQuoteLineItemSchema = z.strictObject({
  description: textSchema.max(200),
  quantity: z.int().positive().max(1_000_000),
  unit_price_lkr: positiveLkrAmountSchema,
  line_total_lkr: positiveLkrAmountSchema,
});
export type CanonicalQuoteLineItem = z.infer<typeof canonicalQuoteLineItemSchema>;

export const canonicalQuotePayloadSchema = z.strictObject({
  domain: z.literal(QUOTE_SHIELD_DOMAIN),
  procurement_id: idSchema,
  supplier_id: idSchema,
  revision_number: z.int().positive().max(10_000),
  items: z.array(canonicalQuoteLineItemSchema).min(1).max(50),
  total_lkr: positiveLkrAmountSchema,
  delivery_days: z.int().positive().max(365),
  payee_address: textSchema.max(200),
  issued_at: timestampSchema,
  valid_until: timestampSchema,
  nonce: z.string().regex(/^[0-9a-fA-F-]{16,128}$/, "nonce must be 16-128 hex/uuid chars"),
});
export type CanonicalQuotePayload = z.infer<typeof canonicalQuotePayloadSchema>;

export const signedQuoteEnvelopeSchema = z.strictObject({
  payload: canonicalQuotePayloadSchema,
  key_id: textSchema.max(120),
  signature_hex: ed25519SignatureHexSchema,
});
export type SignedQuoteEnvelope = z.infer<typeof signedQuoteEnvelopeSchema>;

export const quoteShieldCheckSchema = z.strictObject({
  key: z.enum([
    "signature_integrity",
    "key_authority",
    "validity_window",
    "payee_binding",
    "arithmetic_consistency",
    "prompt_injection_guard",
    "price_anomaly_guard",
  ]),
  label: textSchema,
  status: z.enum(["PASS", "FAIL", "WARN", "NOT_APPLICABLE"]),
  reason_code: quoteShieldReasonCodeSchema.optional(),
  detail: textSchema,
});
export type QuoteShieldCheck = z.infer<typeof quoteShieldCheckSchema>;

export const quoteShieldFraudSignalSchema = z.strictObject({
  code: quoteShieldReasonCodeSchema,
  severity: quoteShieldRiskLevelSchema,
  message: textSchema,
});
export type QuoteShieldFraudSignal = z.infer<typeof quoteShieldFraudSignalSchema>;

export const quoteShieldVerificationResultSchema = z.strictObject({
  quote_id: idSchema,
  procurement_id: idSchema,
  supplier_id: idSchema,
  revision_number: z.int().positive(),
  quote_hash: sha256HexSchema,
  status: quoteShieldStatusSchema,
  risk_level: quoteShieldRiskLevelSchema,
  cryptographic_verified: z.boolean(),
  signing_key_id: textSchema.nullable(),
  signing_key_fingerprint: sha256HexSchema.nullable(),
  signing_key_status: supplierKeyStatusSchema.nullable(),
  payee_bound: z.boolean(),
  arithmetic_valid: z.boolean(),
  within_validity: z.boolean(),
  prompt_injection_detected: z.boolean(),
  price_anomaly_detected: z.boolean(),
  reason_codes: z.array(quoteShieldReasonCodeSchema),
  checks: z.array(quoteShieldCheckSchema),
  fraud_signals: z.array(quoteShieldFraudSignalSchema),
  verified_at: timestampSchema,
  evidence_label: z.literal(QUOTE_SHIELD_EVIDENCE_LABEL),
});
export type QuoteShieldVerificationResult = z.infer<typeof quoteShieldVerificationResultSchema>;
