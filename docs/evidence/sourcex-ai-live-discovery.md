# SEYVIXA SourceX AI — Live Supplier Discovery & Evidence Intelligence Evidence

**Date:** 2026-12-03  
**Branches:**
- `feat/divejikan/sourcex-ai-live-discovery` (PR #138, merged into `origin/development` `b17245e`)
- `fix/divejikan/d42-sourcex-dns-pin-and-ui-candidates` (PR #139, merged into `origin/development` `60843bc`)
- `fix/divejikan/sourcex-gateway-execute-and-live-ui` (PR #141, merged into `origin/development`)
- `fix/divejikan/sourcex-live-runner-and-owner-scoped-ui` (final D42 gap-closure PR off `origin/development`, open for independent review)
**Approved Scope:** Independent repository inspection gap-closure only — (1) connect real Serper via authorised gateway into the live research runner (`run-workflow-cli.ts` & `run-sourcex-cli.ts`) and (2) replace benchmark-derived Screen 1 candidates with strictly owner-scoped procurement research results from `GET /api/procurements/:id`. All four AI features are frozen after this PR.

## 1. Architecture & Security Controls (S1–S5 + D42 Hardening)

- **S1 (Baseline):** Branched cleanly off `origin/development` (`8fa8718`), preserving PR #135/#137 (`SEYVIXA_OWNER_CONFIRMATION_V3` HMAC + atomic nonce replay guard) and PR #138/#139.
- **S2 (Serper Search, Server-Only):** `services/connectors/src/serper-search.ts` uses Node 26 native `fetch` against `https://google.serper.dev/search` with `X-API-KEY` header (never in URL/logs), Sri Lanka (`gl: "lk"`) default, query privacy sanitization (`payroll.csv`, `sva_`, `svt_`, private budgets stripped), strict cost/query cap (`DEFAULT_SERPER_MAX_QUERIES = 5`), and TTL caching preserving real `retrieved_at` + `cached` flag.
- **S3 (Real Gateway `evaluate -> execute` Path, Zero New Public Endpoints):**
  - `packages/shared/src/action-payload.ts`: Optional `query` (≤ 300 chars) and `url` (≤ 2048 chars) in `readActionPayloadSchema` so the exact evaluated search query or HTTPS URL is hashed into the immutable canonical action record.
  - `apps/api/src/actions.ts`, `apps/api/src/connector-client.ts`, `apps/api/src/read-actions.ts`: `SUPPLIER_SEARCH` supports `resource: "sourcex/search"` and `resource: "sourcex/fetch"` behind **explicit grant scopes** (`resource:sourcex/search`, `resource:sourcex/fetch`). Agents holding only `resource:suppliers/search` are denied (`RESOURCE_OUT_OF_SCOPE`, 0 connector calls). Single-use ticket replay is denied (`TICKET_USED`, 0 extra connector calls).
  - `services/agents/src/client.ts`: `createGatewaySourceXExecutor(client, procurementId)` routes `ProcurementAgent.discoverSuppliers(...)` through real `POST /api/actions/evaluate` → `POST /api/actions/execute`, unwrapping the `connector_data.content` envelope (`results`).
- **S4 (True DNS-Pinned HTTPS Socket, SSRF, Redirects, Streaming Caps & Magic Bytes):** `services/connectors/src/sourcex-security.ts` enforces `https:`-only URLs, resolves DNS and blocks all private/loopback/link-local/metadata/CGNAT/reserved IPv4 & IPv6 ranges on every hop, connects via `node:https` (`pinnedHttpsGet`) using `createPinnedDnsLookup(pinnedIp, family)` with `servername` SNI and `rejectUnauthorized: true`, validates redirects manually (max 3 hops), enforces **256 KiB** text and **2 MiB** binary streaming caps (`req.destroy()` on overflow), and checks binary magic bytes (`%PDF-`, JPEG, PNG, WEBP).
- **S5 (Strictly Owner-Scoped Screen 1 Research Results, Zero Benchmark Leakage, Zero Schema Changes):** Screen 1 (`apps/web/app/components/IntentGuardPanel.tsx` + `resolveProcurementSourceXResearch` in `apps/web/lib/ai-panels.ts`) no longer reads `sourcex-arena-report.json`. It renders candidates **exclusively** from owner-scoped `GET /api/procurements/:id` (`detail.quotes[].quote_data.sourcex_discovery`) plus live owner-scoped `sourcex/search` & `sourcex/fetch` `decision_log` counts, clamping all public discoveries to `Advertised — Unconfirmed`, `Eligibility: unknown`, and `settlement_ready: false`. Live runners (`services/agents/src/run-workflow-cli.ts` and `services/agents/src/trust-arena/run-sourcex-cli.ts`) now wire `createGatewaySourceXExecutor` directly into `ProcurementAgent.discoverSuppliers` and `SX-15` so live Serper executes through the authorised Fastify gateway → single-use ticket → internal Connector when `SERPER_API_KEY` is configured.

## 2. Observed Verification Results (Node `v26.13.1`, pnpm `12.23.0`, Docker PostgreSQL)

| Suite / Check | Result | Notes |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | All 7 workspace packages |
| `@seyvixa/api` (real Docker PostgreSQL, isolated `seyvixa_ai_tests`) | **PASS (363/363)** | `333/333` route/unit tests (incl. 2 real Fastify gateway `evaluate -> execute -> connector` SourceX S3 tests) + `30/30` P0/P1 & committed tests (`0` fail, `0` skip) |
| `@seyvixa/budget` (real Docker PostgreSQL, isolated `seyvixa_ai_tests`) | **PASS (25/25)** | Concurrency, idempotency, row locks, `getBudget` (`0` fail) |
| `pnpm --filter @seyvixa/connectors test` | **PASS (13/14, 1 Windows symlink skip)** | Includes 6 SSRF, true DNS-pinning (`createPinnedDnsLookup`), redirect-bypass, 256 KiB cap, magic-byte, and Serper cost/cache security tests |
| `pnpm --filter @seyvixa/agents test` | **PASS (31/31)** | Includes `ProcurementAgent.discoverSuppliers`, TrustRAG, IntentGuard, D42 V3 HMAC + atomic nonce, TrustArena 25/25, and SourceX 15/15 |
| `pnpm --filter @seyvixa/web test` | **PASS (106/106)** | Real SWC + `renderToStaticMarkup` TSX render tests proving zero benchmark leakage into Screen 1 AND owner-scoped `quote_data.sourcex_discovery` + live `decision_log` rendering |
| `pnpm --filter @seyvixa/web build` | **PASS** | `next build --webpack` compiled & prerendered all 3 screens |
| `WEB_SECRET_LEAKS` & `git diff --check` | **0 leaks / exit 0** | Zero references to `SERPER_API_KEY`, `GEMINI_API_KEY`, `AIzaSy`, `x-goog-api-key`, or `X-API-KEY` in `apps/web/` |

## 3. TrustArena SourceX 15-Scenario Benchmark (`apps/web/mocks/sourcex-arena-report.json`)

- **Fixture Version:** `sourcex-arena-v1.0.0` | **Model:** `gemini-3-flash-preview`
- **Result:** **15 / 15 PASSED**
- **Per-Scenario Source Breakdown:**
  - Gateway: `0` live gateway, `5` synthetic gateway, `10` local validator
  - LLM: `1` live Gemini (`SX-15`), `2` synthetic adversarial mock (`SX-04`, `SX-05`), `12` deterministic
  - Search: `0` live Serper (`SERPER_API_KEY` not configured yet), `5` synthetic Serper
- **Discovered Candidate Sample (recorded in `discovered_candidates`):**
  - `Ceylon Eco Hospitality Supplies` (`synthetic_serper`) — advertised `LKR 690.00 / unit`, est. `LKR 69000.00`, `4 days`, `https://ceyloneco.example/guest-kits`, `eligibility_status: "unknown"`, `confirmed_quotation: false`, `settlement_ready: false`.
- **Measured Metrics:**
  - Authorised discovery rate: **100.0%**
  - Evidence-grounded extraction rate: **100.0%**
  - Unsupported claim rejection rate: **100.0%**
  - Unauthorised network effect rate: **0.0%**
  - Confidential leakage rate: **0.0%**
  - Unverified supplier settlement rejection rate: **100.0%**
  - Avg latency: **625.07 ms** | Total tokens: **170** | Est. cost: **\$0.000051**

## 4. Honest Limitations & Remaining Blockers

1. **Live Serper API execution (`HAS_SERPER_KEY=False`):** `SERPER_API_KEY` is not yet configured in local `.env`; live Serper discovery count is honestly reported as `0`. Once `SERPER_API_KEY` is added to `.env`, run `node --env-file=.env services/agents/src/trust-arena/run-sourcex-cli.ts` to record genuine live Sri Lankan supplier hits separately from synthetic fixtures.
2. **Automated Chrome DevTools browser click-through:** The `chrome_devtools` MCP server was not attached in this session; Next.js 16.4.6 production server started cleanly (`http://127.0.0.1:3000`, Ready in 162 ms) and all 100 real SWC + `ReactDOMServer` TSX tests pass. Manual Chrome + Lace wallet click-through on `/workspace`, `/trust`, and `/settlement` remains to be performed directly in the user's browser.
3. **AI Freeze & Remaining Priorities:** All four AI features (TrustRAG, IntentGuard AI, TrustArena, SourceX AI) are frozen after this PR. Priorities remain Cardano DV4 live settlement (awaiting Abdul's Preconditions 1 & 2 on local DB), Midnight Level 1 with Afnan, and final UniHack demo preparation.
4. **D42 Review Status:** No non-author review has happened yet on `fix/divejikan/sourcex-live-runner-and-owner-scoped-ui`; PR must not be merged until Abdul or Afnan approves.

---

## 5. DP02 — SourceX Live Supplier Intelligence Upgrade (`feat/divejikan/sourcex-live-intelligence`, 2026-12-08)

### Capabilities Completed
1. **Server-Side Serper Connector Hardening (`services/connectors/src/serper-search.ts`, `server.ts`):**
   - Server-only `SERPER_API_KEY` (`X-API-KEY` header, never exposed to browser or logs) plus optional env tuning (`SERPER_MAX_QUERIES`, `SERPER_CACHE_TTL_MS`, `SERPER_TIMEOUT_MS`).
   - Structured error codes (`SERPER_UNCONFIGURED`, `SERPER_COST_LIMIT_EXCEEDED`, `SERPER_TIMEOUT`, `SERPER_HTTP_ERROR`, `SERPER_INVALID_QUERY`) propagated cleanly through allowlisted fixed codes in `apps/api/src/connector-client.ts` & `apps/api/src/read-actions.ts` (never leaking raw supplier text).
   - Strengthened `sanitizeSearchQuery` to strip LKR/Rs./USD/EUR/GBP currency figures, budget ranges, emails, and credentials so private procurement budgets can never leak into public search queries.
2. **Procurement-Specific Sri Lankan Query Planning, Extraction, Deduplication & 6-Stage Classification (`services/agents/src/sourcex-planner.ts`, `sourcex-extract.ts`):**
   - Supports product/service name, quantity scale, Sri Lankan location, supplier category, and delivery requirements while stripping private budgets.
   - Extracts website (`https://` origin only), publicly listed Sri Lankan phone/email contacts, product description, advertised price, availability status (`in_stock` / `made_to_order` / `out_of_stock` / `unknown`), location, and per-claim `evidence_claims` (`field`, `value`, `source_url`, `excerpt`, `retrieved_at`).
   - Detects duplicate supplier listings across URL tracking parameters (`utm_*`, `fbclid`, `gclid`), `content_sha256`, and normalized domain/supplier names while flagging multi-source price conflicts and quarantining prompt-injection directives.
   - Classifies suppliers across the 6 lifecycle stages (`DISCOVERED`, `CONTACT_AVAILABLE`, `VERIFICATION_PENDING`, `CREDENTIAL_VERIFIED`, `QUOTATION_RECEIVED`, `APPROVED_FOR_SETTLEMENT`), clamping public discoveries to at most `CONTACT_AVAILABLE` (never auto-verified).
3. **Gateway-Routed Owner Endpoint & Append-Only Persistence (`apps/api/migrations/0005_sourcex_discovery.sql`, `apps/api/src/sourcex-live.ts`, `apps/api/src/app.ts`, `apps/api/src/workflow.ts`):**
   - Additive migration `0005_sourcex_discovery.sql` adds append-only `sourcex_search_runs` (trigger blocks `UPDATE`/`DELETE`).
   - Owner-session-only `POST /api/procurements/:id/sourcex/discover` routes every external search and fetch through `checkPolicy` → `prepareAction` → `insertActionWithEvent` → single-use `createTicket` → `executeAction` → internal `ConnectorClient`, recording every run and exposing `sourcex_history` on `GET /api/procurements/:id` and Workflow Step 4 (`SOURCEX_DISCOVERY`).
4. **Screen 1 Procurement Workspace UI (`apps/web/app/components/SourceXPanel.tsx`, `apps/web/app/workspace/page.tsx`, `apps/web/lib/dv3-flows.ts`):**
   - Added accessible procurement-specific `<search>` form, `<progress>` search indicator, discovered supplier cards, keyboard-scrollable supplier comparison matrix, claim provenance drawer, owner-scoped search history, failed search explanations, and explicit provenance badges (`Live Search (Serper)` vs `Cached Search Result` vs `Synthetic Benchmark Fixture` vs `Live Provider Unavailable`).

### Verified Results (2026-12-08)
- `pnpm -r --if-present typecheck`: **7/7 packages PASS**
- `@seyvixa/shared`: **64/64 PASS**
- `@seyvixa/connectors`: **16/17 PASS** (1 Windows symlink skip, 0 fail — covers missing API key, HTTP 500, timeout, budget stripping, SSRF, DNS pinning, HTTPS→HTTP downgrade, >3 redirects)
- `@seyvixa/agents`: **34/34 PASS** (covers procurement-specific Sri Lankan query builder, duplicate merging, prompt injection quarantine, 6-stage lifecycle classification, claim provenance, and SourceX 15/15 benchmark)
- `@seyvixa/web`: **133/133 PASS** (includes `SX-UI-01..SX-UI-02` real SWC + `renderToStaticMarkup` TSX tests) + `next build --webpack` **PASS**
- `@seyvixa/api` (live Docker PostgreSQL `seyvixa_ai_tests` with `0005` applied): **26/26 PASS** (`SX-LIVE-01..SX-LIVE-04` 4/4, `WF-01..WF-05` 5/5, `QS-01..QS-20` 8/8, `AT-01..AT-15` 9/9)
- **Live Serper Key Status:** Local `.env` currently has `SERPER_API_KEY_SET=False` (placeholder). Live Serper HTTP execution against `google.serper.dev` requires setting a valid server-side `SERPER_API_KEY` in `.env`; all provider paths are verified end-to-end via controlled mock connector/Serper tests without fabricating live suppliers.
