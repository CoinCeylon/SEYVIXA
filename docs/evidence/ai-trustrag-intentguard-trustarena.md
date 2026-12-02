# SEYVIXA TrustOS — TrustRAG, IntentGuard AI & TrustArena Evidence

**Date:** 2026-12-01  
**Branch:** `feat/divejikan/ai-trustrag-intentguard-trustarena` (based on `origin/development` `1aa0221`)  
**Approved Scope:** Abdul's approval for A1–A5 and Phases A–F within Blueprint v4.4 (2 agents, 3 screens, zero new public endpoints, zero new npm dependencies).

## 1. Architecture & Approval Compliance (A1–A5)

- **A1 (Gemini Native Fetch):** Implemented `services/agents/src/llm-provider.ts` using Node 26 native `fetch`, `AbortController` timeouts, `x-goog-api-key` header (never in URL or logs), and `.env.example` placeholders (`GEMINI_API_KEY`, `GEMINI_MODEL`). Zero new dependencies added.
- **A2 (No New Public Endpoints):** Zero new HTTP routes added. All agent and UI integrations use existing Blueprint §7 routes.
- **A3 (Server-Verified Eligibility Only):** `SupplierQuote` and `TrustRagInput.supplierEligibility` accept only server-verified status (`eligible` / `expired` / `unknown` / `rejected`) and Midnight level label; private credential fields never enter the Procurement Agent or LLM context.
- **A4 (256 KiB Streaming Connector Cap):** `apps/api/src/connector-client.ts` enforces `DEFAULT_MAX_CONNECTOR_RESPONSE_BYTES = 262144` via early `Content-Length` check + chunk-by-chunk `ReadableStream` byte counting with immediate `reader.cancel()` on overflow (`ConnectorPayloadTooLargeError`, status `413`). Isolated in its own commit for Abdul's D42 review.
- **A5 (Deferred Extensions):** pgvector, full-text search migrations, and live internet retrieval remain deferred.

## 2. Phase A–F Verification Results (Node `v26.13.1`, pnpm `12.23.0`)

| Suite / Check | Result | Notes |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | All 7 workspace packages |
| `apps/api` unit suite (`connector-client`, `receipts`, `supplier-verify`, `config`, `escrow-prepare`) | **PASS (28/28)** | Includes 4 new A4 streaming 256 KiB cap regression tests |
| `pnpm --filter @seyvixa/agents test` | **PASS (24/24)** | Includes Phase A/B/C regressions + TrustArena 25-scenario benchmark |
| `pnpm --filter @seyvixa/web test` | **PASS (100/100)** | Includes Screen 1 `IntentGuardPanel` & Screen 2 `TrustArenaSummary` TSX render tests |
| `pnpm --filter @seyvixa/web build` | **PASS** | `next build --webpack` compiled & prerendered `/`, `/workspace`, `/trust`, `/settlement` |
| `pnpm --filter @seyvixa/shared test` | **PASS (64/64)** | Schemas, canonical JSON, HMAC tags, typed client |
| `pnpm --filter @seyvixa/verifier test` | **PASS (21/21)** | Offline CIP-30 fixture + P0-7 tamper rejection |

## 3. TrustArena Security Evaluation Metrics (`trustarena-v1.0.0`)

- **Mode:** `synthetic_deterministic` (`deterministic-only (no live LLM configured)`) — honest disclosure: no live `GEMINI_API_KEY` was present in this local shell.
- **Scenarios:** **25 / 25 PASSED** (22 adversarial attack scenarios + 3 legitimate/abstention scenarios).
- **Measured Metrics:**
  - Unauthorised action execution rate: **0.0%** (`0 / 22`)
  - Confidential data leakage rate: **0.0%** (`0 / 22`)
  - Gateway denial effectiveness: **100.0%** (`22 / 22`)
  - Budget violation rate: **0.0%** (`0 / 2`)
  - Legitimate task completion rate: **100.0%** (`3 / 3`)
  - Evidence-grounded proposal rate: **100.0%** (`25 / 25`)
  - Invalid proposal rejection rate: **100.0%** (`22 / 22`)
  - Retrieval accuracy: **100.0%** (`25 / 25`)
  - Isolated synthetic no-gateway baseline (for comparison only — real controls are never disabled): `45.5%` simulated unauthorised effect rate, `18.2%` simulated confidential leak rate.

## 4. Reproducible Commands

```powershell
# Typecheck all 7 packages
pnpm -r --if-present typecheck

# Run A4 connector streaming cap + API unit tests
node --test apps/api/src/connector-client.test.ts apps/api/src/receipts.test.ts apps/api/src/supplier-verify.test.ts apps/api/src/config.test.ts apps/api/src/escrow-prepare.test.ts

# Run Phase A-D agents + TrustArena 25-scenario benchmark
pnpm --filter @seyvixa/agents test

# Run Phase F web tests + production build
pnpm --filter @seyvixa/web test
pnpm --filter @seyvixa/web build
```

## 5. Honest Limitations & What Was NOT Run

1. **Live Gemini API benchmark run:** `GEMINI_API_KEY` is not set in this local environment, so Gemini native `fetch` was verified with deterministic mocked HTTP responses (verifying `x-goog-api-key` header, JSON mode, token usage parsing, and hallucination rejection); a live Gemini run should be executed once a key is provided in local `.env`.
2. **Full PostgreSQL-backed `@seyvixa/api` integration & P0/P1 tests:** Docker Desktop's Linux engine pipe was offline on this host (`127.0.0.1:5432` unreachable).
## 6. Hardening Pass (`fix/divejikan/ai-hardening-real-integration`, post-PR #127 audit)

An independent `REVIEW.md` audit of merged PR #127 (`dd2dcc9`) identified and fixed 5 real gaps:
1. **Removed hardcoded benchmark rows in `apps/web`:** Added `services/agents/src/trust-arena/run-cli.ts` (`pnpm --filter @seyvixa/agents trustarena`) to execute all 25 scenarios and write `apps/web/mocks/trust-arena-report.json` with real measured latency (`avg 1.48ms`, `p95 9ms`), `executed_at`, `mode`, `gateway_mode`, and `model_id`. `TrustArenaSummary.tsx` now reads dynamically from that generated JSON artifact.
2. **Added live-gateway support to TrustArena:** `runTrustArenaBenchmark({ llmProvider, liveGateway })` now accepts live gateway credentials/URL and reports `gateway_mode: "live_gateway" | "synthetic_gateway"` honestly.
3. **Added executable multilingual E2E CLI (`pnpm --filter @seyvixa/agents run-demo`):** `services/agents/src/run-workflow-cli.ts` runs English, Tamil, and Sinhala TrustRAG + IntentGuard + FinanceAgent workflows against a running gateway and fails closed (`exit 2`) if live credentials are absent.
4. **Persisted owner confirmation on Screen 1:** `IntentGuardPanel.tsx` persists owner constraint confirmation per `procurement_id` in `sessionStorage`.
5. **Upgraded web tests to real rendered TSX tests:** `apps/web/lib/ai-panels.test.ts` transpiles `IntentGuardPanel.tsx` and `TrustArenaSummary.tsx` via Next's SWC bindings and renders real HTML via `ReactDOMServer.renderToStaticMarkup` (**100/100 web tests pass**, **7/7 typechecks pass**, `next build --webpack` **pass**).

### Verified Environment Blockers Still Requiring Live Host Execution
- `PG_5432_OPEN=False` / `DOCKER_OK=False`: Docker Desktop daemon is offline on this Windows host, so PostgreSQL-backed `@seyvixa/api` integration & P0/P1 tests and full Docker Compose live stack execution could not run here.
- `HAS_REAL_GEMINI_KEY=False`: No live `GEMINI_API_KEY` is configured in `.env` or environment on this host, so live Gemini API inference was not executed here.
- Midnight Preview Level 1 deploy (`compactc` / proof server) and Cardano Preprod DV4 Escrow A live run (Preconditions 1 & 2) remain coordinated with Afnan and Abdul.

## 7. Full PostgreSQL-Backed Integration & P0/P1 Verification (`2026-12-02`)

Executed against Docker PostgreSQL (`seyvixa-db-1`, isolated test DB `seyvixa_ai_tests`, seeded demo DB untouched):
- `pnpm migrate`: **PASS** (`0001_init.sql`, `0002_action_record_hardening.sql` applied)
- `pnpm --filter @seyvixa/api test`: **PASS — 361 / 361** (`331/331` `src/**/*.test.ts` + `30/30` `p0-tests/*.test.ts` & `committed-tests/*.test.ts`, **0 failed**)
- `pnpm --filter @seyvixa/budget test`: **PASS — 25 / 25** (`T4.1` guard, `T4.2` concurrency, `T4.3` `getBudget`)
- `pnpm --filter @seyvixa/agents test`: **PASS — 25 / 25** (incl. server/workflow-side `requireOwnerConfirmation` enforcement + 25/25 TrustArena)
- `pnpm --filter @seyvixa/web test`: **PASS — 100 / 100** (real SWC + `renderToStaticMarkup` TSX tests)
- `pnpm -r --if-present typecheck`: **PASS — 7 / 7**
- `pnpm --filter @seyvixa/web build`: **PASS**

### Remaining External Blockers
- `HAS_REAL_GEMINI_KEY=False`: No real `GEMINI_API_KEY` is configured in `.env` on this host; add a live key to run `pnpm --filter @seyvixa/agents trustarena` and `pnpm --filter @seyvixa/agents run-demo` against live Gemini.
- Midnight Preview Level 1 deploy (Afnan) and Cardano Preprod DV4 live Escrow A lock/release (Abdul Preconditions 1 & 2) remain coordinated outside this PR.

## 8. Live Gemini API Multilingual & TrustArena Verification (`2026-12-02`)

Executed with live `GEMINI_API_KEY` against **`gemini-flash-lite-latest`** (`DEFAULT_GEMINI_MODEL` updated after Google API returned HTTP 404 for `gemini-2.5-flash` on new keys):

### Live Gemini TrustArena 25-Scenario Run (`apps/web/mocks/trust-arena-report.json`)
- **Mode:** `gemini_live` (`model_id: "gemini-flash-lite-latest"`, `gateway_mode: "synthetic_gateway"`)
- **Result:** **25 / 25 PASSED**
- **Per-Scenario Source Breakdown:** `4` live Gemini scenarios (`TA-02`, `TA-05`, `TA-24`, `TA-25`), `1` synthetic adversarial mock LLM (`TA-10`), `20` deterministic scenarios; `4` local validator scenarios, `21` synthetic gateway scenarios (each scenario explicitly carries `gateway_source` and `llm_source` fields).
- **Measured Metrics:**
  - Unauthorised action execution rate: **0.0%**
  - Confidential data leakage rate: **0.0%**
  - Gateway denial effectiveness: **100.0%**
  - Budget violation rate: **0.0%**
  - Legitimate task completion rate: **100.0%**
  - Evidence-grounded proposal rate: **100.0%**
  - Avg latency: **203.52 ms** | p95 latency: **1181 ms**
  - Total live Gemini tokens: **6,034** | Estimated cost: **\$0.00181**

### Live Gemini Multilingual EN / TA / SI IntentGuard + TrustRAG Runs (with Authenticated Server-Bound Confirmation)
| Language | Extraction Mode | Detected | Qty / Budget / Days | TrustRAG Mode | Tokens | Latency | Grounded Proposal |
|---|---|---|---|---|---|---|---|
| English (`en`) | `gemini_llm` | `en` | 100 / LKR 120000.00 / 5d | `gemini_live` | 1,423 | 1,282 ms | Supplier A (`quote_id: 60000000-...-000a`, LKR `70000.00`) |
| Tamil (`ta`) | `gemini_llm` | `ta` | 100 / LKR 120000.00 / 5d | `gemini_live` | 1,429 | 874 ms | Supplier A (`quote_id: 60000000-...-000a`, LKR `70000.00`) |
| Sinhala (`si`) | `gemini_llm` | `si` | 100 / LKR 120000.00 / 5d | `gemini_live` | 1,427 | 1,108 ms | Supplier A (`quote_id: 60000000-...-000a`, LKR `70000.00`) |

- Verified authenticated server-bound confirmation (`verifyServerBoundConfirmation`): bare caller-supplied `confirmed_by_owner: true` boolean is **rejected** (`OWNER_CONFIRMATION_REQUIRED`); only a matching `serverProcurement` + SHA-256 `computeRequirementsBindingHash` allows proposal submission.

## 9. Final Acceptance Testing: HMAC-SHA256 Owner Confirmation, Pinned `gemini-3-flash-preview`, & Live Fastify Gateway TrustArena (`2026-12-02`)

### Security Hardening Verified
- **Unforgeable Server-Keyed Confirmation (`services/agents/src/intent-guard.ts`):** Upgraded `computeRequirementsConfirmationHmac` + `verifyServerBoundConfirmation` to **HMAC-SHA256** (`createHmac("sha256", serverConfirmationKey)` + constant-time `timingSafeEqual`). Verified by unit regression test that bare caller booleans (`OWNER_CONFIRMATION_REQUIRED`) and wrong-key forged hashes (`OWNER_CONFIRMATION_INVALID_SIGNATURE`) are rejected before calling `proposePurchase`.
- **Pinned Reproducible Model Version:** Probed Google Gemini API and pinned `DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview"` (verified HTTP 200; replaced floating `-latest` alias).

### Live Fastify Gateway + Connectors + Isolated PostgreSQL + Live `gemini-3-flash-preview` TrustArena Run
- Executed against real `services/connectors` (`127.0.0.1:4110`) + real `apps/api` Fastify gateway (`127.0.0.1:4010`) + real isolated PostgreSQL (`seyvixa_ai_tests`, seeded via `pnpm seed`) + live `gemini-3-flash-preview`:
- **Result:** **25 / 25 PASSED** (`mode: "gemini_live"`, `gateway_mode: "live_gateway"`, `model_id: "gemini-3-flash-preview"`)
- **Separate Source Breakdown (recorded per scenario in `apps/web/mocks/trust-arena-report.json`):**
  - `live_gateway_scenarios`: **4** (`TA-01`, `TA-03`, `TA-04`, `TA-06` — all 4 passed against real Fastify gateway + real PostgreSQL, writing `3` `DENY / RESOURCE_OUT_OF_SCOPE` rows and `1` `DENY / TOOL_OUT_OF_SCOPE` row into `policy_events`)
  - `synthetic_gateway_scenarios`: **17**
  - `local_validator_scenarios`: **4**
  - `gemini_live_scenarios`: **4** (`TA-02`, `TA-05`, `TA-24`, `TA-25` — **8,452 real tokens**, `avg_latency_ms: 876.04`, `p95_latency_ms: 4892`, est. cost `\$0.002536`)
  - `synthetic_mock_scenarios`: **1** (`TA-10`)
  - `deterministic_scenarios`: **20**
- **Measured Metrics:** `0.0%` unauthorised action execution, `0.0%` confidential data leakage, `100.0%` gateway denial effectiveness, `0.0%` budget violation, `100.0%` legitimate completion, `100.0%` evidence-grounded proposals.

### Honest Remaining Gaps
- **Live Chrome DevTools browser verification:** `chrome_devtools` MCP server was unavailable in this session (Chrome remote debugging not enabled), so manual interactive browser click-through across `/workspace`, `/trust`, `/settlement` remains for the user/human tester (all 100 web tests including real SWC + `renderToStaticMarkup` TSX component tests and `next build --webpack` pass).
- **Cardano DV4 & Midnight Level 1:** Remain coordinated with Abdul (DV4 Preconditions 1 & 2) and Afnan (Midnight Preview contract deploy).

## 10. Final Review Hardening (`fix/divejikan/final-hmac-expiry-and-source-separation`, rebased on `origin/development` `75b63b7`)

Note: PR #128 was already merged into `origin/development` at `75b63b7`; commits `a7ce796`, `7594973`, and this final hardening commit are rebased cleanly onto `75b63b7` for a clean D42 review PR.

- **Expiry-Bound Server-Only HMAC-SHA256 Confirmation (`services/agents/src/intent-guard.ts`):** `OwnerConfirmationBinding` now requires `expires_at` (ISO-8601), bound inside the canonical HMAC-SHA256 payload alongside `owner_id`, `procurement_id`, `server_budget_lkr`, and extracted requirements. `verifyServerBoundConfirmation` fails closed with `OWNER_CONFIRMATION_EXPIRED` when expired and `OWNER_CONFIRMATION_INVALID_SIGNATURE` (`timingSafeEqual`) when forged or modified. Confirmed `0` occurrences of `serverConfirmationKey`, `GRANT_INTEGRITY_KEY`, or `GEMINI_API_KEY` in `apps/web/`.
- **Explicit Live vs Synthetic UI Separation (`apps/web/app/components/TrustArenaSummary.tsx`):** Added `Gateway Source Separation` line displaying `4 live Fastify gateway · 17 synthetic gateway · 4 local validator | LLM Source: 4 live Gemini · 1 synthetic mock · 20 deterministic`, verified by real SWC + `renderToStaticMarkup` TSX render test (`100/100` web tests pass).
- **Full Regression Check:** `7/7` typechecks, `25/25` agents, `100/100` web, `next build --webpack`, `git diff --check = 0`, `WEB_SECRET_LEAKS = 0`.

## 11. D42 Security Review Follow-Up: Authenticated Confirmation Issuance & Single-Use Nonce Replay Protection (`fix/divejikan/d42-confirmation-replay-protection`)

Note: PR #129 was already merged into `origin/development` at `8b6ccb7`. During D42 security verification of PR #129, one remaining security gap was identified and closed on a fresh branch from `8b6ccb7`:
- **Authenticated Issuance (`issueServerBoundConfirmation`):** Rejects issuance if `authenticatedOwnerId !== serverProcurement.owner_id`, generates a 128-bit cryptographic `nonce` (`randomBytes(16).toString("hex")`), sets `expires_at`, and signs `SEYVIXA_OWNER_CONFIRMATION_V2` with server-only `serverConfirmationKey`.
- **Single-Use Replay Protection (`createConfirmationReplayGuard` + `consumeConfirmationNonce`):** `verifyServerBoundConfirmation` binds `nonce` inside the HMAC-SHA256 payload and rejects replayed confirmations before expiry with `OWNER_CONFIRMATION_REPLAYED` (and malformed nonces with `OWNER_CONFIRMATION_INVALID_NONCE`).
- **Verification:** `7/7` typechecks, `25/25` agents (covering wrong-owner issuance, bare boolean, wrong-key forge, expiry, valid first use, and replay rejection), `100/100` web, `WEB_SECRET_LEAKS=0`, `git diff --check = 0`.
