# Extensible Supplier Eligibility Verification Architecture (Phase 3)

> **Module:** `apps/api/src/supplier-verification-service.ts` | **Migration:** `0007_production_readiness.sql` (`supplier_verifications`, `supplier_verification_documents`) | **Complements:** `apps/api/src/supplier-verify.ts` (Midnight Preview ZK)

## 1. Status Lifecycle

| Status | Meaning |
|---|---|
| `UNVERIFIED` | No registration data or supporting evidence submitted yet. |
| `PENDING` | Submitted to an external registry/KYB provider awaiting asynchronous result. |
| `MANUAL_REVIEW` | Default fail-closed state when no external KYB registry API is configured; **Awaiting Verification** by an authorized owner/compliance reviewer. |
| `VERIFIED` | Explicitly verified by an authorized external provider or owner reviewer with an `expires_at` timestamp. |
| `REJECTED` | Explicitly rejected; automatically excluded by the Live Agent Runner from supplier selection. |
| `EXPIRED` | Previously `VERIFIED` record whose `expires_at <= now`; requires re-verification before reuse. |

## 2. Provider Abstraction & Safety Invariants

- **`SupplierVerificationProvider` Interface:** Allows plugging in legitimate external registries (e.g., Sri Lanka ROC / IRD TIN / KYB providers) via server-side environment variables (`SUPPLIER_KYB_API_URL`, `SUPPLIER_KYB_API_KEY`) without changing database schemas or API consumers.
- **Anti-Auto-Verify Guard:** `submitSupplierVerification` enforces that when `provider.isExternalConfigured === false`, a submission **never** transitions to `VERIFIED` merely because documents were uploaded — it transitions to `MANUAL_REVIEW`.
- **Format Validation & Deterministic Risk Scoring:** Validates Sri Lankan (`PV`/`PB`/`GA`/`BR`) and international business registration numbers, TIN/VAT format, and 64-hex SHA-256 document hashes, producing a `0–100` risk score (`LOW` / `MEDIUM` / `HIGH` / `CRITICAL`) and explicit `risk_factors`.
- **Audit Trail:** Every submission and manual review decision writes an audit row to `policy_events`.
