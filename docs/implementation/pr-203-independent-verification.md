# SEYVIXA TrustOS — Independent PR #203 Deep Verification Report

- **Repository:** `CoinCeylon/SEYVIXA`
- **Pull Request:** `#203` (`feat/divejikan/production-readiness-e2e` → `development`)
- **Audited Commit:** `c73887738b225aaef44c963dac8c3c9ffe0fb81c`
- **Verification Date:** 2026-12-10
- **Overall Recommendation:** **REQUEST CHANGES**

> **Audit Scope & Integrity Statement:** This report is based exclusively on direct source-code inspection and live execution against a local Docker PostgreSQL instance (`seyvixa-db-1`) and real Fastify gateway (`buildApp`). No credentials or secrets were exposed, no Cardano transactions were signed or submitted, no Midnight Preview proofs were fabricated, and PR #203 was **not** merged.

---

## 1. Executive Verdict

PR #203 introduces clean, additive PostgreSQL schemas (`0007_production_readiness.sql`), well-structured standalone TypeScript modules (`agent-runner.ts`, `supplier-verification-service.ts`, `services/budget/src/ledger.ts`), honest documentation, and zero regressions across all existing workspace test suites.

However, **three high-severity security/correctness vulnerabilities were reproduced against live PostgreSQL**, and **all three new backend services are currently unwired from the live HTTP API (`apps/api/src/app.ts`) and active procurement workflow (`apps/api/src/workflow.ts`)**. PR #203 should **not** be merged until these findings are resolved.

---

## 2. Detailed Audit Findings

### 2.1 Agent Runner Verification (`apps/api/src/agent-runner.ts`)

| Check | Status | Evidence |
|---|---|---|
| Invoked by real procurement workflow / HTTP API | **FAIL** | `apps/api/src/app.ts`, `apps/api/src/index.ts`, and `apps/api/src/workflow.ts` do **not** import or invoke `agent-runner.ts`. No HTTP routes or background `setInterval` worker loop exist for `agent_execution_sessions`. Live HTTP workflow test (`procurementId = 8491d995-c412-40a3-a4a1-1dd8fa99060c`) created **0** rows in `agent_execution_sessions`. |
| Persistent execution state & idempotent creation | **PASS** | Sessions persist in `agent_execution_sessions`; `idempotency_key` is `UNIQUE` and returns `{ ok: true, repeated: true }` on replay (`PR-01`). |
| Crash recovery & worker claiming | **PARTIAL** | `pollAndRunPendingSessions` resumes `PENDING` and due `FAILED` rows (`PR-02`), but lacks `FOR UPDATE SKIP LOCKED` (multi-worker race risk) and has no lease/heartbeat timeout to recover sessions stranded in `RUNNING` or `EXECUTING` after a hard process crash. |
| Timeout enforcement | **PARTIAL** | `withTimeout` uses `Promise.race`, which rejects the promise after `timeoutMs` but does not cancel in-flight PostgreSQL queries (`AbortController` / `statement_timeout`). |
| Cancellation releases reservations safely | **PASS** | `cancelAgentExecutionSession` calls `deps.budget.release(session.reservationId)` and marks the session `CANCELLED` (`PR-02`). |
| Policy Gateway enforcement during run | **PASS** | `runAgentExecutionSession` enforces `checkPolicy` for `QUOTE_READ` and `PROPOSE_PURCHASE`; suspended agents are denied with `POLICY_DENIED:AGENT_INACTIVE` (`PR-03`). |
| Execution-time revalidation (TOCTOU) | **FAIL** | **VULN-3 (HIGH):** `decideAgentExecutionSession(..., "APPROVE")` (lines 558–590) comments `"(revalidating policy & budget at execution time)"` but performs **zero** revalidation of agent status, grant validity, QuoteShield authenticity/expiry, or supplier verification. Reproduced live (`sessionId = 07d2a440-2bb3-4d1b-9fc7-8a12ca0865f8`, `traceId = trc_8c14a266038dad8d49ef1c6b`): after suspending the agent AND marking the supplier `REJECTED` while `WAITING_FOR_APPROVAL`, calling `APPROVE` still transitioned to `COMPLETED` and committed budget. |
| Agents cannot self-approve | **PASS** | `runAgentExecutionSession` always pauses at `WAITING_FOR_APPROVAL`; approval requires `decideAgentExecutionSession` with `ownerId`. |
| Execution logs immutable & complete | **PASS** | `agent_execution_logs_append_only_trg` blocks `UPDATE`/`DELETE` at the PostgreSQL layer (`PR-01`). |

---

### 2.2 Budget Ledger Security Audit (`services/budget/src/ledger.ts` & `0007_production_readiness.sql`)

| Check | Status | Evidence |
|---|---|---|
| Wired into HTTP API / workflow | **FAIL** | `createInternalBudgetLedger` is exported from `@seyvixa/budget` but not invoked by `apps/api/src/app.ts`, `workflow.ts`, or `agent-runner.ts`. Live HTTP workflow test created **0** rows in `budget_ledger_entries`. |
| Row-lock concurrency across distinct procurements | **PASS** | Live 10-way parallel PostgreSQL connection test (`10 × LKR 20,000` against `LKR 100,000` ledger): **exactly 5 succeeded, 5 blocked (`BUDGET_EXCEEDED`), `reservedLkr = "100000.00"`, `availableLkr = "0.00"`**. |
| Cross-owner idempotency isolation on `transition()` | **FAIL** | **VULN-1 (HIGH):** `transition()` (lines 342–351) queries `budget_ledger_entries WHERE idempotency_key = $1` and returns `{ ok: true, entry, repeated: true }` **without** verifying `owner_id`, `ledger_id`, `procurement_id`, or `targetStage`. Reproduced live: Owner B probing Owner A's key `shared-transition-key-001` received `ok: true` and Owner A's `ledgerId` (`e715b468-dca6-4341-beeb-a0aec1905f62`). |
| Multi-reservation accounting on same `procurementId` | **FAIL** | **VULN-2 (HIGH):** `computeBalances()` (lines 148–165) deduplicates by `e.procurementId` in `latestByGroup`. If two distinct `RESERVED` entries exist for the same `procurementId` on one ledger, the second overwrites the first. Reproduced live: reserving `LKR 70,000.00` then `LKR 25,000.00` on a `LKR 100,000.00` ledger caused `getLedgerBalance()` to report `reservedLkr = "25000.00"` and `availableLkr = "75000.00"` instead of `"95000.00"` / `"5000.00"`, enabling overspending. |
| Approval thresholds & immutability trigger | **PASS** | `requiresApproval` accurately evaluates `reqCents >= toCents(ledger.approvalThresholdLkr)`, and `budget_ledger_entries_append_only_trg` rejects `UPDATE`/`DELETE` (`PR-04`). |
| Failed transaction rollback safety | **PASS** | All writes run inside caller-supplied PostgreSQL transactions (`BEGIN`/`COMMIT`/`ROLLBACK`). |

---

### 2.3 Supplier Verification Audit (`apps/api/src/supplier-verification-service.ts`)

| Check | Status | Evidence |
|---|---|---|
| Wired into HTTP API / active workflow | **FAIL** | Only imported by standalone `agent-runner.ts` and `production-readiness.test.ts`; no HTTP endpoints exist in `app.ts`. |
| Document uploads never auto-verify | **PASS** | `submitSupplierVerification` enforces `!provider.isExternalConfigured && check.status === "VERIFIED" => "MANUAL_REVIEW"` (`PR-01`). |
| Manual review mandatory without external provider | **PASS** | Default `createManualReviewFallbackProvider()` queues submissions into `MANUAL_REVIEW` with `EXTERNAL_REGISTRY_PROVIDER_NOT_CONFIGURED`. |
| Expired verification handling | **PASS** | `getSupplierVerification` computes `EXPIRED` when `status === "VERIFIED"` and `expires_at <= now` (`PR-03`). |
| Supplier ownership & risk-score integrity | **PARTIAL** | Records are scoped by `(supplier_id, owner_id)` and `assessSupplierRisk` computes risk server-side (agents cannot inject `riskScore`). However: (1) `supplier_verification_documents` has **no** immutability trigger; (2) `submitSupplierVerification` uses `ON CONFLICT DO UPDATE`, overwriting prior `REJECTED` or `VERIFIED` state without an append-only history table. |

---

### 2.4 Midnight Verification Audit

| Layer | Status | Evidence |
|---|---|---|
| Compact contract (`contracts/midnight/eligibility/supplier_eligibility.compact`) | **PASS** | Contract source and local unit tests (`supplier_eligibility.test.mjs`, `issuer_seed.test.mjs`) exist. |
| Preview Indexer Verifier Adapter (`apps/api/src/supplier-verify.ts`) | **PASS** | `createMidnightPreviewVerifier` queries GraphQL `transactions(offset: { hash })`, checks `contractActions.address`, issuer, expiry, and public state (`last_verified_supplier`, `last_challenge_nonce`), failing closed on mismatch or error. |
| Local simulation (`LEVEL 2`) | **PASS** | Honest fallback labelled `LEVEL 2 — Simulated verification` when Preview config is absent. |
| Server-side ZK proof generation & Preview submission | **FAIL / NOT IMPLEMENTED** | No ZK prover or Preview transaction submitter is integrated in `apps/api` (only standalone `contracts/midnight/eligibility/deploy-preview.mjs`). |
| Live Midnight Preview verification | **BLOCKED** | Neither `MIDNIGHT_INDEXER_URL` nor `MIDNIGHT_CONTRACT_ADDRESS` is configured in `.env`; no live Preview transaction can be verified in this environment. |

---

### 2.5 Cardano Escrow Verification Audit

| Layer | Status | Evidence |
|---|---|---|
| Aiken Plutus V3 Validator (`contracts/cardano/validators/escrow.ak`) | **PASS** | Enforces `datum.locked_amount > 0`, buyer signature + minimum supplier payout on `Release`, and `interval.is_entirely_after(validity_range, refund_deadline)` + buyer signature + buyer payout on `Refund`. |
| Builders, Inspector, Reconciler & CIP-30 | **PASS** | Verified via `@seyvixa/chain` (`37/38` pass; 1 live-Preprod skipped), `@seyvixa/api` P0/committed suite (`30/30` pass), and `@seyvixa/web` CIP-30 suite (`145/145` pass). Duplicate submission and tx-substitution checks pass. |
| Live Preprod Lock / Release / Refund Execution | **BLOCKED** | `BLOCKFROST_PROJECT_ID` is set in `.env`, but live signing/submission is intentionally blocked pending Abdul's Lace CIP-30 wallet registration and explicit human authorization (DV4). |

---

## 3. End-to-End API & Database Execution Record

Executed via real Fastify `buildApp` + real PostgreSQL (`seyvixa_pr203_audit`, migrations `0001`–`0007` applied, dropped after run):

- `POST /api/auth/login` → `200 OK` (`HttpOnly` owner session cookie issued)
- `POST /api/procurements` → `201 Created`, `procurementId = 8491d995-c412-40a3-a4a1-1dd8fa99060c`
- `POST /api/procurements/8491d995-c412-40a3-a4a1-1dd8fa99060c/workflow` (`action: "start"`) → `200 OK`, `status = "AWAITING_OWNER_APPROVAL"`, `reservationId = b1eda6f0-5256-4a84-b3b4-9c99ef51de5f`
- `POST /api/procurements/8491d995-c412-40a3-a4a1-1dd8fa99060c/workflow` (`action: "approve"`) → `200 OK`, `status = "SETTLEMENT_PREPARED"`
- **Integration check:** `agent_execution_sessions` rows for this procurement = **`0`**; `budget_ledger_entries` rows for this procurement = **`0`**.

---

## 4. Full Regression Suite Results (Commit `c738877`)

| Suite | Result |
|---|---|
| `pnpm -r --if-present typecheck` | **PASS** (7/7 packages) |
| PostgreSQL migrations `0001`–`0007` | **PASS** (`ON_ERROR_STOP=1`) |
| `@seyvixa/api` (real PostgreSQL) | **406 / 406 PASS** (`376` src + `30` P0/committed) |
| `@seyvixa/budget` (real PostgreSQL) | **25 / 25 PASS** |
| `@seyvixa/shared` | **64 / 64 PASS** |
| `@seyvixa/agents` | **34 / 34 PASS** |
| `@seyvixa/connectors` | **16 / 17 PASS** (`1` skipped — live Serper env) |
| `@seyvixa/chain` | **37 / 38 PASS** (`1` skipped — live Blockfrost env) |
| `@seyvixa/web` tests + `next build --webpack` | **145 / 145 PASS**, build **PASS** (`30/30` routes) |

---

## 5. Required Fixes Before Merge

1. **Fix VULN-1 (`services/budget/src/ledger.ts:transition()`):** Scope idempotency lookup by `AND owner_id = $2` and assert `entry.ledgerId === ledgerId && entry.procurementId === procurementId && entry.lifecycleStage === input.targetStage` (throwing `BudgetLedgerError` on mismatch, never returning another owner's row). Add a regression test.
2. **Fix VULN-2 (`services/budget/src/ledger.ts:reserve()` & `computeBalances()`):** Either reject a second active reservation for the same `(ledger_id, procurement_id)` (return `RESERVATION_ALREADY_EXISTS`) or track a unique `reservation_group_id` per reservation so multiple reservations cannot overwrite one another in `computeBalances()`. Add a concurrent & double-reservation regression test.
3. **Fix VULN-3 (`apps/api/src/agent-runner.ts:decideAgentExecutionSession()`):** Before transitioning `APPROVED → EXECUTING`, revalidate: (a) agent is still `ACTIVE` and `checkPolicy` (`PROPOSE_PURCHASE`) still returns `ALLOW`; (b) `verifyStoredQuoteReadOnly` is not `FAILED`/`REVOKED_KEY`/`EXPIRED`; (c) `getSupplierVerification` is not `REJECTED`/`EXPIRED`. Release budget and fail closed if any revalidation fails. Add a TOCTOU regression test.
4. **Clarify or Wire Integration Points:** Either wire `agent-runner.ts`, `supplier-verification-service.ts`, and `ledger.ts` into the HTTP API (`app.ts`) / `workflow.ts` (within Blueprint §7 governance), OR explicitly document in PR #203 that they are persistence/service foundations not yet mounted on HTTP routes.
5. **Harden `pollAndRunPendingSessions` & `supplier_verification_documents`:** Use `FOR UPDATE SKIP LOCKED` + lease expiry for crash recovery in `agent-runner.ts`, and add an append-only immutability trigger on `supplier_verification_documents` plus a guard preventing overwrite of `REJECTED` supplier records without explicit owner action.

---

## 6. Final Recommendation

**REQUEST CHANGES** — Do not merge PR #203 until **VULN-1**, **VULN-2**, and **VULN-3** are fixed with automated PostgreSQL regression tests and the unwired HTTP/workflow integration scope is explicitly resolved.
