// Phase 3 — Extensible Supplier Eligibility Verification Service
// Replaces bare simulated-boolean verification with an extensible provider abstraction,
// business registration & tax ID format validation, SHA-256 document evidence tracking,
// deterministic risk scoring, expiry/re-verification, and fail-closed MANUAL_REVIEW when
// no external KYB registry API is configured. Never auto-verifies on document upload.

import { idSchema } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { supplierExists } from "./owner-scope.ts";

export type SupplierVerificationStatus =
  | "UNVERIFIED"
  | "PENDING"
  | "VERIFIED"
  | "REJECTED"
  | "EXPIRED"
  | "MANUAL_REVIEW";

export type SupplierRiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type VerificationDocumentType =
  | "BUSINESS_REGISTRATION"
  | "TAX_CERTIFICATE"
  | "BANK_CONFIRMATION"
  | "QUALITY_CERTIFICATION"
  | "IDENTITY_PROOF";

export interface SupplierVerificationDocumentInput {
  readonly documentType: VerificationDocumentType;
  readonly documentRef: string;
  readonly sha256Hash: string;
}

export interface SupplierVerificationInput {
  readonly ownerId: string;
  readonly supplierId: string;
  readonly businessRegNumber?: string;
  readonly taxId?: string;
  readonly countryCode?: string;
  readonly documents?: readonly SupplierVerificationDocumentInput[];
  readonly now?: Date;
}

export interface SupplierProviderCheckResult {
  readonly status: SupplierVerificationStatus;
  readonly riskScore: number;
  readonly riskLevel: SupplierRiskLevel;
  readonly riskFactors: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly verifiedBy: string | null;
  readonly expiresAt: Date | null;
  readonly notes: string;
}

export interface SupplierVerificationProvider {
  readonly name: string;
  readonly isExternalConfigured: boolean;
  verify(input: {
    readonly supplierId: string;
    readonly businessRegNumber: string | null;
    readonly taxId: string | null;
    readonly countryCode: string;
    readonly documents: readonly SupplierVerificationDocumentInput[];
    readonly now: Date;
  }): Promise<SupplierProviderCheckResult>;
}

export interface SupplierVerificationRecord {
  readonly id: string;
  readonly supplierId: string;
  readonly ownerId: string;
  readonly providerName: string;
  readonly status: SupplierVerificationStatus;
  readonly businessRegNumber: string | null;
  readonly taxId: string | null;
  readonly countryCode: string;
  readonly riskScore: number | null;
  readonly riskLevel: SupplierRiskLevel;
  readonly riskFactors: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly reviewerNotes: string | null;
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly expiresAt: string | null;
  readonly updatedAt: string;
}

const SHA256_RE = /^[0-9a-f]{64}$/i;
// Sri Lanka ROC company reg (PV/PB/GA/BR + digits) or general international alphanumeric reg
const LK_REG_RE = /^(?:PV|PB|GA|BR|W|WP)[-\s]?\d{3,10}$/i;
const GENERIC_REG_RE = /^[A-Z0-9][A-Z0-9-]{3,24}$/i;
// Sri Lanka TIN (9 digits) or VAT/international tax ID
const TAX_ID_RE = /^[A-Z0-9-]{6,20}$/i;

export function assessSupplierRisk(input: {
  readonly businessRegNumber: string | null;
  readonly taxId: string | null;
  readonly countryCode: string;
  readonly documents: readonly SupplierVerificationDocumentInput[];
}): { readonly score: number; readonly level: SupplierRiskLevel; readonly factors: string[] } {
  let score = 20;
  const factors: string[] = [];

  if (!input.businessRegNumber) {
    score += 30;
    factors.push("MISSING_BUSINESS_REGISTRATION_NUMBER");
  } else if (
    input.countryCode.toUpperCase() === "LK"
      ? !LK_REG_RE.test(input.businessRegNumber)
      : !GENERIC_REG_RE.test(input.businessRegNumber)
  ) {
    score += 25;
    factors.push("UNRECOGNIZED_BUSINESS_REGISTRATION_FORMAT");
  }

  if (!input.taxId) {
    score += 20;
    factors.push("MISSING_TAX_ID");
  } else if (!TAX_ID_RE.test(input.taxId)) {
    score += 20;
    factors.push("INVALID_TAX_ID_FORMAT");
  }

  const hasRegDoc = input.documents.some((d) => d.documentType === "BUSINESS_REGISTRATION");
  if (!hasRegDoc) {
    score += 15;
    factors.push("MISSING_BUSINESS_REGISTRATION_DOCUMENT");
  }

  const clamped = Math.min(100, Math.max(0, score));
  const level: SupplierRiskLevel =
    clamped >= 75 ? "CRITICAL" : clamped >= 50 ? "HIGH" : clamped >= 30 ? "MEDIUM" : "LOW";
  return { score: clamped, level, factors };
}

/**
 * Default safe provider when no external government/KYB registry API is configured.
 * Strictly NEVER marks a supplier VERIFIED merely because documents were uploaded;
 * transitions valid submissions to MANUAL_REVIEW ("Awaiting Verification").
 */
export function createManualReviewFallbackProvider(): SupplierVerificationProvider {
  return {
    name: "internal_manual_review_queue",
    isExternalConfigured: false,
    async verify(input) {
      const risk = assessSupplierRisk(input);
      const evidenceRefs = input.documents.map((d) => `${d.documentType}:${d.sha256Hash.toLowerCase()}`);

      if (!input.businessRegNumber && input.documents.length === 0) {
        return {
          status: "UNVERIFIED",
          riskScore: risk.score,
          riskLevel: risk.level,
          riskFactors: risk.factors,
          evidenceRefs,
          verifiedBy: null,
          expiresAt: null,
          notes: "No business registration number or supporting documents supplied.",
        };
      }

      return {
        status: "MANUAL_REVIEW",
        riskScore: risk.score,
        riskLevel: risk.level,
        riskFactors: [...risk.factors, "EXTERNAL_REGISTRY_PROVIDER_NOT_CONFIGURED"],
        evidenceRefs,
        verifiedBy: null,
        expiresAt: null,
        notes:
          "No external KYB registry provider configured; queued for explicit owner/compliance manual review (never auto-verified on upload).",
      };
    },
  };
}

function mapVerificationRow(row: Record<string, unknown>, now: Date): SupplierVerificationRecord {
  const rawStatus = String(row.status) as SupplierVerificationStatus;
  const expiresAtDate = row.expires_at ? new Date(String(row.expires_at)) : null;
  const effectiveStatus: SupplierVerificationStatus =
    rawStatus === "VERIFIED" && expiresAtDate !== null && !Number.isNaN(expiresAtDate.getTime()) && expiresAtDate <= now
      ? "EXPIRED"
      : rawStatus;

  return {
    id: String(row.id),
    supplierId: String(row.supplier_id),
    ownerId: String(row.owner_id),
    providerName: String(row.provider_name),
    status: effectiveStatus,
    businessRegNumber: row.business_reg_number ? String(row.business_reg_number) : null,
    taxId: row.tax_id ? String(row.tax_id) : null,
    countryCode: String(row.country_code ?? "LK"),
    riskScore: row.risk_score !== null && row.risk_score !== undefined ? Number(row.risk_score) : null,
    riskLevel: String(row.risk_level ?? "MEDIUM") as SupplierRiskLevel,
    riskFactors: Array.isArray(row.risk_factors) ? (row.risk_factors as string[]) : [],
    evidenceRefs: Array.isArray(row.evidence_refs) ? (row.evidence_refs as string[]) : [],
    reviewerNotes: row.reviewer_notes ? String(row.reviewer_notes) : null,
    verifiedBy: row.verified_by ? String(row.verified_by) : null,
    verifiedAt: row.verified_at ? new Date(String(row.verified_at)).toISOString() : null,
    expiresAt: expiresAtDate && !Number.isNaN(expiresAtDate.getTime()) ? expiresAtDate.toISOString() : null,
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

export async function submitSupplierVerification(
  db: Queryable,
  input: SupplierVerificationInput,
  provider: SupplierVerificationProvider = createManualReviewFallbackProvider(),
): Promise<{ ok: true; record: SupplierVerificationRecord } | { ok: false; status: 400 | 404; error: string }> {
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const supplierId = idSchema.parse(input.supplierId).toLowerCase();
  const now = input.now ?? new Date();

  if (!(await supplierExists(db, supplierId))) {
    return { ok: false, status: 404, error: "SUPPLIER_NOT_FOUND" };
  }

  const docs = input.documents ?? [];
  for (const doc of docs) {
    if (!SHA256_RE.test(doc.sha256Hash) || !doc.documentRef.trim()) {
      return { ok: false, status: 400, error: "INVALID_VERIFICATION_DOCUMENT" };
    }
  }

  const businessRegNumber = input.businessRegNumber?.trim() || null;
  const taxId = input.taxId?.trim() || null;
  const countryCode = (input.countryCode ?? "LK").trim().toUpperCase();

  const check = await provider.verify({
    supplierId,
    businessRegNumber,
    taxId,
    countryCode,
    documents: docs,
    now,
  });

  // Safety invariant: an unconfigured fallback provider can never assert VERIFIED
  const safeStatus: SupplierVerificationStatus =
    !provider.isExternalConfigured && check.status === "VERIFIED" ? "MANUAL_REVIEW" : check.status;

  const res = await db.query(
    `INSERT INTO supplier_verifications
       (supplier_id, owner_id, provider_name, status, business_reg_number, tax_id, country_code,
        risk_score, risk_level, risk_factors, evidence_refs, reviewer_notes, verified_by, verified_at, expires_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14, $15, $16)
     ON CONFLICT (supplier_id, owner_id) DO UPDATE SET
       provider_name = EXCLUDED.provider_name,
       status = EXCLUDED.status,
       business_reg_number = EXCLUDED.business_reg_number,
       tax_id = EXCLUDED.tax_id,
       country_code = EXCLUDED.country_code,
       risk_score = EXCLUDED.risk_score,
       risk_level = EXCLUDED.risk_level,
       risk_factors = EXCLUDED.risk_factors,
       evidence_refs = EXCLUDED.evidence_refs,
       reviewer_notes = EXCLUDED.reviewer_notes,
       verified_by = EXCLUDED.verified_by,
       verified_at = EXCLUDED.verified_at,
       expires_at = EXCLUDED.expires_at,
       updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [
      supplierId,
      ownerId,
      provider.name,
      safeStatus,
      businessRegNumber,
      taxId,
      countryCode,
      check.riskScore,
      check.riskLevel,
      JSON.stringify(check.riskFactors),
      JSON.stringify(check.evidenceRefs),
      check.notes,
      check.verifiedBy,
      safeStatus === "VERIFIED" ? now : null,
      check.expiresAt,
      now,
    ],
  );

  const verificationId = String(res.rows[0]!.id);
  for (const doc of docs) {
    await db.query(
      `INSERT INTO supplier_verification_documents
         (verification_id, supplier_id, owner_id, document_type, document_ref, sha256_hash, review_status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
      [verificationId, supplierId, ownerId, doc.documentType, doc.documentRef.trim(), doc.sha256Hash.toLowerCase()],
    );
  }

  await db.query(
    `INSERT INTO policy_events (agent_id, action, decision, reason_code, resource)
     VALUES (NULL, 'SUPPLIER_VERIFICATION_SUBMIT', $1, $2, $3)`,
    [safeStatus === "REJECTED" ? "DENY" : "ALLOW", safeStatus === "REJECTED" ? "RESOURCE_OUT_OF_SCOPE" : "ALLOW", `suppliers/${supplierId}`],
  );

  return { ok: true, record: mapVerificationRow(res.rows[0]!, now) };
}

export async function reviewSupplierVerification(
  db: Queryable,
  input: {
    readonly ownerId: string;
    readonly supplierId: string;
    readonly decision: "VERIFIED" | "REJECTED";
    readonly reviewerNotes: string;
    readonly validForDays?: number;
    readonly now?: Date;
  },
): Promise<{ ok: true; record: SupplierVerificationRecord } | { ok: false; status: 400 | 404; error: string }> {
  const ownerId = idSchema.parse(input.ownerId).toLowerCase();
  const supplierId = idSchema.parse(input.supplierId).toLowerCase();
  const now = input.now ?? new Date();
  const validDays = input.validForDays ?? 90;
  const expiresAt =
    input.decision === "VERIFIED" ? new Date(now.getTime() + validDays * 24 * 60 * 60 * 1000) : null;

  const res = await db.query(
    `UPDATE supplier_verifications
        SET status = $3,
            reviewer_notes = $4,
            verified_by = $5,
            verified_at = $6,
            expires_at = $7,
            updated_at = $8
      WHERE supplier_id = $1 AND owner_id = $2
      RETURNING *`,
    [
      supplierId,
      ownerId,
      input.decision,
      input.reviewerNotes.trim(),
      `owner:${ownerId}`,
      input.decision === "VERIFIED" ? now : null,
      expiresAt,
      now,
    ],
  );
  if (res.rows.length !== 1) {
    return { ok: false, status: 404, error: "SUPPLIER_VERIFICATION_NOT_FOUND" };
  }

  await db.query(
    `INSERT INTO policy_events (agent_id, action, decision, reason_code, resource)
     VALUES (NULL, 'SUPPLIER_VERIFICATION_REVIEW', $1, $2, $3)`,
    [
      input.decision === "VERIFIED" ? "ALLOW" : "DENY",
      input.decision === "VERIFIED" ? "ALLOW" : "RESOURCE_OUT_OF_SCOPE",
      `suppliers/${supplierId}`,
    ],
  );

  return { ok: true, record: mapVerificationRow(res.rows[0]!, now) };
}

export async function getSupplierVerification(
  db: Queryable,
  ownerId: string,
  supplierId: string,
  now: Date = new Date(),
): Promise<SupplierVerificationRecord | null> {
  const cleanOwner = idSchema.parse(ownerId).toLowerCase();
  const cleanSupplier = idSchema.parse(supplierId).toLowerCase();
  const res = await db.query(
    `SELECT * FROM supplier_verifications WHERE supplier_id = $1 AND owner_id = $2`,
    [cleanSupplier, cleanOwner],
  );
  if (res.rows.length !== 1) return null;
  return mapVerificationRow(res.rows[0]!, now);
}
