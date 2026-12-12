# SEYVIXA TrustOS — Honest Production-Readiness Scorecard

**Date:** 2026-12-11  
**Branch:** `feat/post-mvp-hardening`  
**Overall Conclusion:** **NOT PRODUCTION-READY.** SEYVIXA TrustOS is a hardened, test-verified **testnet prototype / pre-pilot architecture**. Real money, Cardano Mainnet, production SSO/MFA, live external FX credentials, live Midnight non-simulated issuer deployment, funded automated refund execution, non-author D42 sign-offs, and genuine SME field interviews remain pending.

---

## Status of the 5 Original External Critical-Evaluation Gaps (Plus Production Ops as Item 6)

| # | Gap | Current Status | Explicit Explanation |
|---|---|---|---|
| **1** | **Live refund (Cardano Preprod)** | **OPEN (`PARTIAL` — emulated only)** | Refund state machine, D85/D72 fee cap (`5,000,000` lovelace), failure injection, and PostgreSQL double-refund / release-vs-refund concurrency locks are implemented and tested (`EMULATED`). **No live gateway Preprod refund transaction has been executed** (`BLOCKED — needs funded Preprod wallet` + D85 approval). |
| **2** | **Simulated Midnight issuer** | **OPEN (`PARTIAL` — no live issuer run)** | Cryptographic Ed25519 issuer with challenge binding, expiry, revocation, replay & tamper tests and fail-closed Preview adapter are implemented. **No live Midnight Preview transaction has been executed with this real issuer** (`BLOCKED — needs MIDNIGHT_ISSUER_PRIVATE_KEY, MIDNIGHT_INDEXER_URL, MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS & proof server`). UI remains **Level 2 — Simulated**. |
| **3** | **Limited independent proof verification (Midnight proofs not verified by `tools/verifier`)** | **OPEN (`PARTIAL` — Cardano Checks 1–5 verified; Midnight Check 6 NOT independently verified)** | `tools/verifier` independently verifies Ed25519 receipt signature, owner `COSE_Sign1`, and Cardano Preprod lock/datum/release/refund (Checks 1–5) with `--json` output and zero API/DB dependency. **Midnight ZK proofs are NOT independently verified by `tools/verifier`** — Check 6 still rests on SEYVIXA's signature / simulated issuer (explicitly disclosed at top of `tools/verifier/TRUST_MODEL.md` and `README.md`). |
| **4** | **Simulated LKR budget** | **OPEN (`PARTIAL` — no live FX feed)** | **Chosen FX source: `ExchangeRate-API v6`** behind swappable `RateProvider` interface with exact `BigInt` minor-unit math and fail-closed `UNAVAILABLE` staleness guard. **No live `FX_API_KEY` is configured** (`BLOCKED — needs credential`); offline tests use `CACHED`/`EMULATED` fixtures only and the app budget remains simulated LKR. |
| **5** | **No genuine SME validation** | **OPEN (`NOT-DONE` — 0 genuine interviews)** | Usability kit, JSON schema, genuine-only analyzer, and CI honesty guards are ready, but **0 genuine SME interviews** have been conducted or logged. |
| **6** | **Production ops *(separate 6th item)*** | **OPEN (`PARTIAL` — foundations only)** | `/healthz`, `/readyz`, `/metrics`, secret redaction, tested local backup/restore drill, local 1,000-request load benchmarks, CI `gitleaks`, and ASVS checklist exist, but production multi-node hosting, OIDC/MFA, KMS/HSM (D40), GitHub branch protection, non-author D42 sign-offs, and external penetration testing remain open. |

---

## Per-Workstream Readiness Scorecard

| Workstream / Area | Status | Evidence | Remaining Gaps |
|---|---|---|---|
| **WS1 — Cardano Preprod Refund Lifecycle** | `PARTIAL` *(emulated / no live source)* | `apps/api/src/refund-lifecycle.ts`, `chain-actions.ts` (fee cap + `FOR UPDATE`), `refund-lifecycle.test.ts`, `refund-concurrency.test.ts`, `docs/runbooks/cardano-live-refund-runbook.md` | Live automated Preprod refund is **BLOCKED — needs funded Preprod wallet** (and D85 approval). |
| **WS2 — Midnight Eligibility Issuer & Adapter** | `PARTIAL` *(emulated / no live source)* | `apps/api/src/midnight-issuer.ts`, `midnight-issuer.test.ts` (4/4 pass), fail-closed `supplier-verify.ts`, `docs/runbooks/midnight-real-issuer-runbook.md` | Live Preview run with real issuer is **BLOCKED — needs Midnight Preview credentials & proof server**. UI stays Level 2 Simulated. |
| **WS3 — Standalone Independent Receipt Verifier** | `DONE-VERIFIED` *(Cardano Checks 1–5; Midnight Check 6 NOT independently verified)* | `tools/verifier` (24/24 tests incl. `--json`, truncated, tampered, replayed), `tools/verifier/TRUST_MODEL.md`, live DV4 receipts `49a54392-...` & `e0f9780f-...` | Does **not** independently verify Midnight ZK proofs (Check 6 rests on SEYVIXA signature / simulated issuer). External D41 fingerprint post pending. |
| **WS4 — Real LKR RateProvider & Integer Money** | `PARTIAL` *(emulated / no live source)* | `services/budget/src/rate-provider.ts` (**chosen source: ExchangeRate-API v6**), `rate-provider.test.ts` (33/33 budget tests incl. 200-trial BigInt property tests), `docs/architecture/lkr-rate-provider.md` | Live FX API execution is **BLOCKED — needs `FX_API_KEY` credential**; offline tests use `CACHED`/`EMULATED` fixtures. |
| **WS5 — Real-World SME Validation Toolkit** | `NOT-DONE` *(toolkit `DONE-VERIFIED`)* | `docs/evidence/sme-usability-and-hypotheses.md`, `schemas/interview-entry.schema.json`, `scripts/analyze-interviews.mjs` + tests | **0 genuine SME interviews logged.** Human interviews (`I1`, `I2`, `I3`) & `T10.2` remain open. |
| **WS6 — Business-User Experience (EN/SI/TA)** | `DONE-VERIFIED` | `PlainLanguageApprovalSummary.tsx` (rendered by `apps/web/app/trust/page.tsx`), `SecurityNotificationCenter.tsx` (rendered by `apps/web/app/security/events/page.tsx`), `ws6-business-ux.test.ts` (160/160 web tests) | Live usability testing with real hospitality SME owners (Tasks U1–U5) pending human recruitment. |
| **WS7 — Expanded Security Testing & STRIDE** | `DONE-VERIFIED` | `ws7-expanded-security.test.ts` (43/43 agents tests), `scripts/secret-scan.mjs`, `docs/architecture/threat-model-stride.md` | External third-party penetration test / formal audit not yet performed. |
| **WS8 — E2E Malicious-AI Security Demo** | `DONE-VERIFIED` | `scripts/demo-security-scenario.mjs`, `docs/architecture/security-demo-storyboard.md` | Final narrated video export remains human-only. |
| **WS9 — Production-Readiness Foundations** | `PARTIAL` | `/healthz`, `/readyz`, `/metrics`, secret redaction (`observability.test.ts`), tested backup/restore drill (`db-backup-restore-drill.mjs`: 32/32 tables in 1.69s), local load benchmark (`apps/api/scripts/load-benchmark.mjs`: `healthz`/`readyz`/`procurements`/`receipts-verify` success paths measured; `approvals` and `escrows` success paths **not measured** — rejection paths only), CI gates, ASVS checklist | Production multi-node hosting, OIDC/MFA, KMS/HSM (D40), GitHub branch protection, and non-author D42 sign-offs remain open. |
