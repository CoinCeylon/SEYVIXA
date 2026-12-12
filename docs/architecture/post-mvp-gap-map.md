# SEYVIXA TrustOS — Post-MVP Hardening Gap Map

**Date:** 2026-12-11  
**Branch:** `feat/post-mvp-hardening` (from `origin/development` `73b92cf`)  
**Decision Record:** Proposed `D85` in [`docs/DECISIONS.md`](../DECISIONS.md) (pending Abdul's approval)

---

## Baseline Verification (Pre-Hardening)

| Check | Result | Notes |
|---|---|---|
| `pnpm -r typecheck` | PASS (7/7 packages) | `shared`, `chain`, `connectors`, `budget`, `agents`, `api`, `web` |
| `@seyvixa/shared` tests | PASS | Clean |
| `@seyvixa/budget` tests | PASS (28/28) | Includes multi-connection PostgreSQL concurrency tests |
| `@seyvixa/chain` tests | PASS (38/38) | Includes live Cardano Preprod tx status query (`7aa45f2e...4d9a`) |
| `@seyvixa/verifier` tests | PASS (21/21) | Includes tamper detection suite |
| `@seyvixa/agents` tests | PASS (34/34) | Includes TrustArena 25/25 + SourceX Arena 15/15 |
| `@seyvixa/web` tests | PASS (158/158) | Includes DV3 label/no-conversion audits & DV5 SSR render tests |
| `@seyvixa/api` tests (isolated `seyvixa_hardening_test`) | PASS (456/456) | 11 migrations applied cleanly |
| `scripts/verify-receipt-fingerprint.mjs` | PASS | Matches `3a21702b...75bba` |
| `scripts/check-dockerignore.mjs` | PASS | Secret exclusions verified |
| `scripts/validate-interview-evidence.mjs` | PASS | Genuine interviews = `0` |

### Environment Credential Availability (Boolean Only — Zero Values Logged)

- `DATABASE_URL`: SET (local Docker PostgreSQL)
- `BLOCKFROST_PROJECT_ID`: SET (Cardano Preprod)
- `GEMINI_API_KEY`: SET
- `SERPER_API_KEY`: SET
- `RECEIPT_SIGNING_PRIVATE_KEY`: SET
- `CARDANO_PREPROD_MNEMONIC` / funded automated signing key: **UNSET** (Lace browser wallet requires human signing)
- `MIDNIGHT_INDEXER_URL` / `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` / `MIDNIGHT_ISSUER_PRIVATE_KEY` / `MIDNIGHT_PROOF_SERVER_URL`: **UNSET**
- `FX_API_KEY` / `CBSL_API_KEY`: **UNSET**

---

## Gap Map by Workstream

| WS | Workstream | Current Implementation | Missing / Gap | Required Credentials / Infra | Primary Risks |
|---|---|---|---|---|---|
| **WS1** | Live Refund Lifecycle (Cardano Preprod) | `buildRefundTx`, `POST /api/escrows/:id/refund`, `inspectSignedTx`, `reconcileAction`, `ensureSettlementReceipts`, `escrow-state-machine.ts`. D45/D71 fixed deadline at 7 days; D72 left fee unpinned. | Dedicated refund lifecycle controller (status: only a library `refund-lifecycle.ts` plus tests exist; it is **not wired into `POST /api/escrows/:id/refund` or execute**) with explicit deadline eligibility, fee-cap pinning (D72), explicit error classification (insufficient UTxO/fee, expired/rejected tx, rollback/reorg, release-vs-refund race, double-refund), refund receipt CLI verification check, failure-injection + emulator tests, and live refund runbook. | Funded Preprod wallet mnemonic (or human Lace signature) + `BLOCKFROST_PROJECT_ID` for live run. | Double-refund or release-vs-refund TOCTOU race; silent fee drain if fee unpinned; unverified refund receipts. |
| **WS2** | Replace Simulated Midnight Issuer | `supplier-verify.ts` has fail-closed Preview indexer adapter (`createMidnightPreviewVerifier`) + contract `supplier_eligibility.compact` deployed on Preview (`0845581b...ea3317`). Issuer is simulated (`ALLOWLISTED_ISSUER_REF`). | Cryptographic credential issuer service (Ed25519 issuer key from env only, never in repo/client) with challenge binding, expiry, revocation registry, replay protection, and full issue → verify → expire → revoke → replay → tamper tests; privacy matrix; live runbook. | `MIDNIGHT_ISSUER_PRIVATE_KEY`, `MIDNIGHT_INDEXER_URL`, `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS`, `MIDNIGHT_PROOF_SERVER_URL`. | Issuer key leakage; revoked/expired credentials accepted; silent downgrade to Level 1 without real proof. |
| **WS3** | Independent Proof & Receipt Verification | `tools/verifier` checks 1–5 (Ed25519, COSE_Sign1, Blockfrost Preprod lock/datum/release/refund) + Check 6 honest Midnight note. | Standalone CLI enhancements: deterministic `--json` output mode, `--offline` mode, optional `--midnight-indexer` public state check (still failing closed when unavailable/unverified), explicit refund receipt verification test + tamper demo fixtures (valid, tampered, replayed, truncated), and <5-command auditor quickstart + trust model doc. | Public Blockfrost Preprod key (or `--offline` for Checks 1–2); public Midnight Preview indexer URL for Check 6. | Verifier trusting SEYVIXA API/DB; ambiguous exit codes; untrusted embedded public keys. |
| **WS4** | Real LKR Purchasing-Budget Data Source | `services/budget` uses integer-cent simulated LKR; `services/agents/src/money.ts` has integer cents. Zero real FX/LKR rate provider. | Swappable `RateProvider` interface + CBSL/FX provider + recorded-fixture `CACHED`/`EMULATED` provider; strict provenance (`source`, `rateType`, `fetchedAt`, `stalenessMs`, `status`); **fail-closed** stale/unavailable blocking (`UNAVAILABLE`); integer minor-unit money/conversion math (zero floats) with rounding rules and property-based tests. | Live FX/CBSL API access or `FX_API_KEY` (if unavailable, `CACHED/EMULATED` fixture provider + `BLOCKED — needs credential` for live key). | Floating-point drift; stale rates silently authorizing overspend; unlabeled fallback rates. |
| **WS5** | Real-World SME Validation Toolkit | `docs/evidence/interview-log.md` (0 genuine), 8-entry `interview-log.sample.md`, `sme-interview-guide.md`, `validate-interview-evidence.mjs`, `submit-interview.mjs`. | Usability-test scenarios (task-based), structured JSON/YAML log schema, genuine-only analysis script (`scripts/analyze-interviews.mjs` refusing to mix sample entries), measurable adoption hypotheses protocol, and extended CI guard blocking false validation claims across docs/pitch/UI. | Human SME participants (interviews stay `0` genuine). | Sample data leaking into real findings; PII in logs; unverified adoption claims. |
| **WS6** | Business-User Experience (SME Owner) | 6-step stepper, `#61308C` redesign, EN/TA/SI on IntentGuard/ActionTwin, ReceiptCard voucher. | Non-technical SME UI audit, plain-language EN/SI/TA copy helpers, simplified approval summary ("what / how much / to whom / what happens next"), plain-language financial summary, and a **Security Notification Center** component translating blocked/suspicious events into safe plain language with WCAG AA accessibility, keyboard support, UI tests, and usability-test script. | None (frontend + tests). | Exposing internal stack traces or policy internals to UI; hiding SIMULATED/NOT-EXECUTED risk labels. |
| **WS7** | Expanded Security Testing | TrustArena 25/25, SourceX Arena 15/15, P0/P1 suite, multi-agent E2E. | Expanded TrustArena & gateway security tests: direct/indirect prompt injection (quotes, docs, search, EN/SI/TA, base64/obfuscated), privilege escalation, unauthorized tool execution, transaction manipulation (amount/payee swap, replay, TOCTOU, double-spend), quote tampering, parser/gateway property/fuzz tests, dependency audit + secret scanning in CI, and updated STRIDE threat model. | None (automated local + CI). | Regression in Policy Gateway; tuned/weakened assertions masking real bugs. |
| **WS8** | End-to-End Malicious-AI Security Demo | `scripts/demo-preflight.mjs`, `docs/runbooks/demo-storyboard-and-release-checklist.md`. | Deterministic, executable `scripts/demo-security-scenario.mjs` running the full attack-to-verification chain (prompt injection → flagged → unauthorized purchase blocked → owner approval → ActionTwin `SIMULATED — NOT EXECUTED` → approved execution → receipt → standalone verifier → tamper rejected) with preflight (`READY`/`NOT READY`), honest Midnight level, and matching storyboard. | Local API/DB or self-contained deterministic harness (real code paths). | Fabricated demo output instead of real system execution. |
| **WS9** | Production-Readiness Foundations | Basic Fastify logging, Dockerfiles, `.github/workflows/ci.yml`. | Structured secret/PII-redacted logger, `/healthz` + `/readyz` + `/metrics` endpoints, alert rules doc, tested PostgreSQL backup & restore drill script, escrow/refund reconciliation job, incident/key-rotation/outage runbooks, load test script + real measured local numbers, SBOM + dependency audit + secret scan, OWASP ASVS checklist, and honest `docs/production-readiness-scorecard.md`. | Local Docker PostgreSQL for backup/restore drill & local API for load benchmark. | Overclaiming "production-ready"; logging secrets or bearer tokens; untested restore scripts. |
