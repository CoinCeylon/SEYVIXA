# SEYVIXA SourceX AI — Live Supplier Discovery & Evidence Intelligence Evidence

**Date:** 2026-12-03  
**Branches:**
- `feat/divejikan/sourcex-ai-live-discovery` (PR #138, merged into `origin/development` `b17245e`)
- `fix/divejikan/d42-sourcex-dns-pin-and-ui-candidates` (D42 follow-up hardening off `origin/development` `b17245e`, open for independent review)
**Approved Scope:** Abdul's approval for S1–S5, Phases B–H, and final D42 hardening (2 agents, 3 screens, zero new public endpoints, zero new npm dependencies, zero DB migrations, receipt schema v0 unchanged).

## 1. Architecture & Security Controls (S1–S5 + D42 Hardening)

- **S1 (Baseline):** Branched cleanly off `origin/development` (preserving PR #135 / #137's `SEYVIXA_OWNER_CONFIRMATION_V3` HMAC + atomic nonce replay guard).
- **S2 (Serper Search, Server-Only):** `services/connectors/src/serper-search.ts` uses Node 26 native `fetch` against `https://google.serper.dev/search` with `X-API-KEY` header (never in URL/logs), Sri Lanka (`gl: "lk"`) default, query privacy sanitization (`payroll.csv`, `sva_`, `svt_`, private budgets stripped), strict cost/query cap (`DEFAULT_SERPER_MAX_QUERIES = 5`), and TTL caching preserving real `retrieved_at` + `cached` flag.
- **S3 (No New Public Endpoints):** Internal connector routes `/connector/sourcex/search` and `/connector/sourcex/fetch` sit behind `CONNECTOR_GATEWAY_CREDENTIAL` in `services/connectors/src/server.ts`. Zero new public endpoints added.
- **S4 (True DNS-Pinned HTTPS Socket, SSRF, Redirects, Streaming Caps & Magic Bytes):** `services/connectors/src/sourcex-security.ts` enforces `https:`-only URLs, resolves DNS and blocks all private/loopback/link-local/metadata/CGNAT/reserved IPv4 & IPv6 ranges on every hop, connects via `node:https` (`pinnedHttpsGet`) using `createPinnedDnsLookup(pinnedIp, family)` so the TLS socket connects exclusively to the pre-validated IP with `servername` SNI and `rejectUnauthorized: true` (preventing TOCTOU DNS rebinding), validates redirects manually (max 3 hops), enforces **256 KiB** streaming cap for text/HTML/JSON/CSV and **2 MiB** streaming cap for PDF/JPEG/PNG/WEBP (destroying the request immediately on overflow), and checks binary magic bytes (`%PDF-`, JPEG, PNG, WEBP).
- **S5 (ProcurementAgent Capability, 6-Dimension Classification & Screen 1 Discovered Candidates, Zero Schema Changes):** `ProcurementAgent.discoverSuppliers(...)` (`services/agents/src/procurement-agent.ts`) wires SourceX directly into the existing Procurement Agent (no 3rd agent). `services/agents/src/sourcex-planner.ts` & `sourcex-extract.ts` separate `discovered_supplier`, `advertised_price`, `unconfirmed_quotation`, `confirmed_quotation`, `eligibility_verified`, and `settlement_ready`. Newly discovered suppliers always begin with `eligibility_status: "unknown"`, `confirmed_quotation: false`, and `settlement_ready: false`; foreign currencies are never silently converted to LKR; scraped crypto addresses are never used. Screen 1 (`apps/web/app/components/IntentGuardPanel.tsx`) renders the actual discovered supplier candidates table (supplier name, product, advertised unit price + est. LKR total, delivery days, clickable `https://` source URL, `retrieved_at`, `Advertised — Unconfirmed`, `Eligibility: unknown`, and `Live Serper` vs `Synthetic Serper` badge).

## 2. Observed Verification Results (Node `v26.13.1`, pnpm `12.23.0`, Docker PostgreSQL)

| Suite / Check | Result | Notes |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | All 7 workspace packages |
| `@seyvixa/api` (real Docker PostgreSQL, isolated `seyvixa_ai_tests`) | **PASS (361/361)** | `331/331` route/unit tests + `30/30` P0/P1 & committed tests (`0` fail, `0` skip) |
| `@seyvixa/budget` (real Docker PostgreSQL, isolated `seyvixa_ai_tests`) | **PASS (25/25)** | Concurrency, idempotency, row locks, `getBudget` (`0` fail) |
| `pnpm --filter @seyvixa/connectors test` | **PASS (13/14, 1 Windows symlink skip)** | Includes 6 SSRF, true DNS-pinning (`createPinnedDnsLookup`), redirect-bypass, 256 KiB cap, magic-byte, and Serper cost/cache security tests |
| `pnpm --filter @seyvixa/agents test` | **PASS (31/31)** | Includes `ProcurementAgent.discoverSuppliers`, TrustRAG, IntentGuard, D42 V3 HMAC + atomic nonce, TrustArena 25/25, and SourceX 15/15 |
| `pnpm --filter @seyvixa/web test` | **PASS (100/100)** | Real SWC + `renderToStaticMarkup` TSX render tests asserting Screen 1 discovered supplier candidates (`Ceylon Eco Hospitality Supplies`, `69000.00`, `https://ceyloneco.example/guest-kits`, `Advertised — Unconfirmed`, `Synthetic Serper`, `scope="col"`) & Screen 2 benchmarks |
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
2. **Manual browser & Lace wallet verification, Cardano DV4 live settlement, and Midnight Level 1:** Remain unaffected and ready to proceed independently (DV4 still awaits Abdul's Preconditions 1 & 2 on the local DB: Demo Hotel Owner wallet registration + Supplier A/B/C `payee_address`).
3. **D42 Review Status:** No non-author review has happened yet on `fix/divejikan/d42-sourcex-dns-pin-and-ui-candidates`; PR must not be merged until Abdul or Afnan approves.
