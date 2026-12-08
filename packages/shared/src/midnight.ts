// Shared Zod contracts for Midnight Supplier Eligibility Verification Evidence (DP04)
// Preserves honest distinction between:
// - LEVEL 1 — Midnight Preview verified
// - LEVEL 2 — Simulated verification
import { z } from "zod";
import { idSchema } from "./primitives.ts";

export const MIDNIGHT_LEVEL_1_UI_LABEL = "LEVEL 1 — Midnight Preview verified" as const;
export const MIDNIGHT_LEVEL_2_UI_LABEL = "LEVEL 2 — Simulated verification" as const;

export const midnightVerificationEvidenceSchema = z
  .object({
    id: idSchema,
    procurement_id: idSchema,
    supplier_id: idSchema,
    supplier_name: z.string().max(200).nullable(),
    credential_issuer: z.string().min(1).max(200),
    credential_expiry: z.string().max(64).nullable(),
    verification_level: z.union([z.literal(1), z.literal(2)]),
    verification_level_label: z.enum([MIDNIGHT_LEVEL_1_UI_LABEL, MIDNIGHT_LEVEL_2_UI_LABEL]),
    verification_mode: z.enum(["midnight_preview_zk", "simulated_fallback"]),
    preview_tx_hash: z.string().regex(/^[0-9a-f]{64}$/i).nullable(),
    contract_address: z.string().max(160).nullable(),
    challenge_nonce: z.string().min(1).max(128),
    verified_at: z.string().min(1).max(64),
    valid: z.boolean(),
    failure_reason: z.string().max(500).nullable(),
    verification_reference: z.string().min(1).max(200),
  })
  .strict();

export type MidnightVerificationEvidence = z.infer<typeof midnightVerificationEvidenceSchema>;
