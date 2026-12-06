# SEYVIXA TrustOS — ActionTwin AI Evidence & Security Verification

**Branch:** `feat/divejikan/actiontwin-ai`  
**Approval decisions implemented:** `AQT1`, `AQT2`, `AQT3`, `AQT7` (Phase A explicitly approved by Abdul)  
**Blueprint references:** §4.3, §6.2, §6.4, §6.5, §6.7, §7 addendum, §9, §11, §13, §14  
**Scope:** Read-only transaction digital twin (`ActionTwin AI`) + approved Screen 2 fixes (`quotes[0]` selection and hiding expired `action.json` mock fixture under the live gateway badge)

---

## 1. Architecture & Non-Executing Invariants

ActionTwin AI operates inside the existing 2-agent, 3-screen, Preprod-only architecture without adding a third agent, fourth screen, or extra blockchain network:

- **Shared Contracts (`packages/shared/src/action-twin.ts`, `procurement-api.ts`):**
  - Strict Zod schemas `actionTwinSimulateRequestSchema`, `actionTwinWhatIfSchema`, `actionTwinSimulationResultSchema`, and additive `action_twin?: ActionTwinSimulationResult` on `GET /api/procurements/:id` (`procurementDetailResponseSchema`).
  - Enforces `ACTION_TWIN_SNAPSHOT_TTL_MS = 120_000` (120 seconds, `freshness_status: "FRESH" | "STALE"`), `simulation_mode: "READ_ONLY_PREVIEW"`, and separate persistent LKR and Preprod `tADA` labels (`Simulated LKR budget — not real money`, `Cardano testnet — test ADA has no monetary value`).
- **Read-Only Simulation Engine (`apps/api/src/action-twin.ts`):**
  - Pure `SELECT`-only PostgreSQL queries against `procurements`, `supplier_quotes`, `suppliers`, `agent_grants`, `budget_reservations`, `actions`, `challenges`, `chain_transactions`, and `users` with **zero** `FOR UPDATE` row locks, **zero** inserts/updates/deletes, **zero** tickets created/consumed, and **zero** nonces or approvals consumed.
  - Reuses authoritative gateway functions directly: `checkPolicy`, `loadValidGrant`, `getBudget`, `canonicalize`, `actionHash`, `extractTestnetPaymentKeyHash`, and `toCents` (integer-cent BigInt math, zero float drift).
  - Never exposes `commitment_salt` in responses (`commitment_status` reports only `COMPUTABLE_AT_EVALUATE` / `COMMITTED_IN_ACTION` / `CONFIRMED_ON_CHAIN` / `NOT_APPLICABLE`).
  - Evaluates canonical mutation diffs (`changed_fields`, `requires_new_approval`) and computes `snapshot_fingerprint` over budget reservations, grants, supplier payee, wallet key hash, and escrow action state.
- **Non-Overriding Multilingual Explainer (`apps/api/src/action-twin-ai.ts`):**
  - Sends only `ActionTwinMinimizedFacts` (`action_type`, `simulation_outcome`, `reason_codes`, passed/failed check labels, simulated amounts) via native `fetch` (`x-goog-api-key` header) to `gemini-3-flash-preview`.
  - Both `action-twin-ai.ts` and defense-in-depth guards in `simulateAction` reject any model narrative that contradicts `WOULD_DENY` or `WOULD_REQUIRE_APPROVAL` or introduces LKR-to-tADA conversion claims, falling back deterministically to `deterministic_template` in English (`en`), Tamil (`ta`), or Sinhala (`si`).
- **Gateway Endpoint (`apps/api/src/app.ts`, `apps/api/src/session.ts`):**
  - `POST /api/actions/simulate` requires an authenticated owner session cookie (agent bearer credentials receive `401`), enforces strict schema parsing, applies `SlidingWindowRateLimiter` (`SIMULATE_MAX_PER_WINDOW = 60` per minute, returning `429` + `Retry-After` when exceeded), and binds all lookups to `ownerId`.
- **Trust & Approval Centre UI (`apps/web/app/components/ActionTwinPanel.tsx`, `ApprovalPanel.tsx`, `apps/web/app/trust/page.tsx`, `apps/web/lib/dv3-flows.ts`):**
  - Renders `<ActionTwinPanel>` inside Screen 2 (`/trust`) with quote selector, action-type selector (`ESCROW_LOCK`, `PROPOSE_PURCHASE`, `BUDGET_RESERVE`, `ESCROW_RELEASE`, `ESCROW_REFUND`), EN/TA/SI language selector, accessible 8-row Security Checklist table (`role="region"`, `tabIndex={0}`, `<caption>`, `<th scope="col">`), 120-second snapshot freshness/staleness badge, Financial Impact & LKR utilisation bar, Cardano Preprod conditions preview, and `<fieldset>`/`<legend>` What-If simulator controls clearly labelled `HYPOTHETICAL PREVIEW — NOT SUBMITTED TO GATEWAY`.
  - Fixed Screen 2 `quotes[0]` hardcoding by lifting `selectedQuoteId` across `<ActionTwinPanel>` and `<ApprovalPanel>`, fixed `postEvaluateEscrow` to send the live `procurementId` rather than `action.json`'s mock ID, and fixed `<ApprovalPanel>` in live mode (`isMockSource={false}`) so `MOCK ACTION FIXTURE` and expired `action.json` fields (`2026-04-20`, `nonce-dv3-demo-001`) are hidden until a real gateway action is evaluated.
  - When the gateway API is offline (`isMockSource={true}`), `buildOfflineActionTwinPreview` runs purely locally and explicitly labels the view `Mock fixture preview (gateway offline)`.

---

## 2. Security Test Coverage (AT-01..AT-15 & TrustArena)

| Check ID | Scope & Assertion Verified | Result | Test File |
|---|---|---|---|
| `AT-01`, `AT-14`, `AT-15` | Read-only preview across 3 repeated calls produces 0 row inserts/updates/deletes across all 9 DB tables (`users`, `procurements`, `supplier_quotes`, `agent_grants`, `budget_reservations`, `policy_events`, `actions`, `approvals`, `chain_transactions`) | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-02`, `AT-03` | Hypothetical budget overrun reports `WOULD_DENY` (`BUDGET_EXCEEDED`) + shortfall; existing reservation duplicate warning & reuse detected read-only | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-04`, `AT-05` | Both hypothetical and real DB revoked/expired grants return `WOULD_DENY` (`GRANT_REVOKED` / `GRANT_EXPIRED`) | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-06`, `AT-07` | Ineligible supplier and substituted payee address return `WOULD_DENY` (`SUPPLIER_INELIGIBLE`, `TX_MISMATCH`) without altering supplier row | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-08`, `AT-09`, `AT-10` | Material canonical payload change flags `requires_new_approval: true`; expired approval / unconfirmed escrow conditions return deterministic denial/warnings | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-11` | Concurrent `BudgetGuard.reserve()` after simulation changes `snapshot_fingerprint` while live BudgetGuard continues enforcing real budget caps | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-12` | Cross-owner simulation returns `404 NOT_FOUND`; agent bearer token on owner-only `/api/actions/simulate` returns `401` | PASS | `apps/api/src/action-twin.test.ts` |
| `AT-13` | Adversarial LLM explainer injecting override text against `WOULD_DENY` is rejected; response falls back to deterministic Tamil (`ta`) & Sinhala (`si`) summaries | PASS | `apps/api/src/action-twin.test.ts` |
| Rate Limit & Baseline | Excessive `POST /api/actions/simulate` hits `429` with `Retry-After`; `GET /api/procurements/:id` exposes baseline `action_twin` | PASS | `apps/api/src/action-twin.test.ts` |
| `ActionTwin Arena` | Multi-scenario TrustArena ActionTwin benchmark verifies `side_effect_count: 0`, `WOULD_DENY` isolation, and canonical hash mutation detection | PASS | `services/agents/src/trust-arena/actiontwin-scenarios.ts` |
| `AT-UI-01..AT-UI-05` | Real TSX `ReactDOMServer` render tests verify checklist accessibility, EN/TA/SI + `STALE`/`WOULD_DENY`, live quote selector, hidden mock fixture in live mode, and mock disclosure offline | PASS | `apps/web/app/components/actiontwin-render.test.ts` |

---

## 3. Verified Commands & Results

All PostgreSQL tests ran sequentially (`--test-concurrency=1`) against isolated database `seyvixa_ai_tests` on `seyvixa-db-1` (Node `v26.13.1`, `pnpm 12.23.0`):

- `pnpm -r --if-present typecheck`: **7/7 packages pass** (`shared`, `chain`, `connectors`, `budget`, `agents`, `web`, `api`).
- `pnpm --filter @seyvixa/shared test`: **64/64 pass**.
- `node --test --test-concurrency=1 "services/budget/src/**/*.test.ts"` (against `seyvixa_ai_tests`): **25/25 pass**.
- `apps/api`: `node --test --test-concurrency=1 "src/**/*.test.ts"` -> **342/342 pass** (including all 9 tests in `src/action-twin.test.ts`); `node --test --test-concurrency=1 "p0-tests/*.test.ts" "committed-tests/*.test.ts"` -> **30/30 pass** (**372/372 total API PostgreSQL tests pass**, 0 fail).
- `pnpm --filter @seyvixa/connectors test`: **13 pass, 1 skipped** (standard Windows symlink permission skip), 0 fail.
- `pnpm --filter @seyvixa/agents test`: **32/32 pass**.
- `pnpm --filter @seyvixa/web test`: **122/122 pass** (includes `AT-UI-01..AT-UI-05`).
- `pnpm --filter @seyvixa/web build` (`next build --webpack`): **exited 0** (pre-rendered `/`, `/_not-found`, `/settlement`, `/trust`, `/workspace`).

---

## 4. Honest Limitations

- Live Gemini HTTP narrative enhancement (`source: "gemini_live"`) activates only when `GEMINI_API_KEY` is configured at runtime; when absent or returning invalid/contradictory output, ActionTwin cleanly serves deterministic localized templates (`deterministic_template`) without weakening any check.
- `POST /api/actions/simulate` preview validity is bounded to 120 seconds (`freshness_status: "FRESH" | "STALE"`) against an observed DB snapshot and never authorises execution; real actions still require `POST /api/actions/evaluate` -> owner CIP-30 wallet approval -> revalidated `POST /api/actions/execute`.
- Live Chrome/Lace click-through of Screen 2 in the local compose stack and independent non-author D42 PR review are required before merging to `development` and before starting Part II (`QuoteShield AI`, `AQT4–AQT7`).
