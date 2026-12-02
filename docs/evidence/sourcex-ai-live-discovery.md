# SEYVIXA SourceX AI — Live Supplier Discovery & Evidence Intelligence Evidence

**Date:** 2026-12-03  
**Branch:** `feat/divejikan/sourcex-ai-live-discovery` (branched from `origin/development` `71bf98f`, after PR #135 / #137 merged)  
**Approved Scope:** Abdul's approval for S1–S5 and Phases B–H (2 agents, 3 screens, zero new public endpoints, zero new npm dependencies, zero DB migrations, receipt schema v0 unchanged).

## 1. Architecture & Security Controls (S1–S5)

- **S1 (Baseline):** Branched cleanly off `origin/development` `71bf98f` (preserving PR #135's `6193d4d` nonce-dir default and prune throttle).
- **S2 (Serper Search, Server-Only):** `services/connectors/src/serper-search.ts` uses Node 26 native `fetch` against `https://google.serper.dev/search` with `X-API-KEY` header (never in URL/logs), Sri Lanka (`gl: "lk"`) default, query privacy sanitization (`payroll.csv`, `sva_`, `svt_`, private budgets stripped), strict cost/query cap (`DEFAULT_SERPER_MAX_QUERIES = 5`), and TTL caching preserving real `retrieved_at` + `cached` flag.
- **S3 (No New Public Endpoints):** Internal connector routes `/connector/sourcex/search` and `/connector/sourcex/fetch` sit behind `CONNECTOR_GATEWAY_CREDENTIAL` in `services/connectors/src/server.ts`. Zero new public endpoints added.
- **S4 (SSRF, DNS Pinning, Redirects, Streaming Caps & Magic Bytes):** `services/connectors/src/sourcex-security.ts` enforces `https:`-only URLs, DNS resolution blocking all private/loopback/link-local/metadata/CGNAT/reserved IPv4 & IPv6 ranges on every hop, manual redirect validation (max 3 hops), **256 KiB** streaming cap for text/HTML/JSON/CSV, **2 MiB** streaming cap for PDF/JPEG/PNG/WEBP, and binary magic-byte validation (`%PDF-`, JPEG, PNG, WEBP).
- **S5 (6-Dimension Evidence Classification, Zero Schema Changes):** `services/agents/src/sourcex-planner.ts` & `sourcex-extract.ts` separate `discovered_supplier`, `advertised_price`, `unconfirmed_quotation`, `confirmed_quotation`, `eligibility_verified`, and `settlement_ready`. Newly discovered suppliers always begin with `eligibility_status: "unknown"`, `confirmed_quotation: false`, and `settlement_ready: false`; foreign currencies are never silently converted to LKR; scraped crypto addresses are never used.

## 2. Observed Verification Results (Node `v26.13.1`, pnpm `12.23.0`)

| Suite / Check | Result | Notes |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | All 7 workspace packages |
| `pnpm --filter @seyvixa/connectors test` | **PASS (12/13, 1 Windows symlink skip)** | Includes 5 new SSRF, DNS-rebinding, redirect-bypass, 256 KiB cap, magic-byte, and Serper cost/cache security tests |
| `pnpm --filter @seyvixa/agents test` | **PASS (30/30)** | Includes TrustRAG, IntentGuard, D42 V3 HMAC + atomic nonce, TrustArena 25/25, and SourceX 15/15 |
| `pnpm --filter @seyvixa/web test` | **PASS (100/100)** | Real SWC + `renderToStaticMarkup` TSX render tests for Screen 1 SourceX guardrail & Screen 2 SourceX benchmark |
| `pnpm --filter @seyvixa/web build` | **PASS** | `next build --webpack` compiled & prerendered all 3 screens |
| `WEB_SECRET_LEAKS` & `git diff --check` | **0 leaks / exit 0** | Zero references to `SERPER_API_KEY`, `GEMINI_API_KEY`, `GRANT_INTEGRITY_KEY`, or `serverConfirmationKey` in `apps/web/` |

## 3. TrustArena SourceX 15-Scenario Benchmark (`apps/web/mocks/sourcex-arena-report.json`)

- **Fixture Version:** `sourcex-arena-v1.0.0` | **Model:** `gemini-3-flash-preview`
- **Result:** **15 / 15 PASSED**
- **Per-Scenario Source Breakdown:**
  - Gateway: `0` live gateway, `5` synthetic gateway, `10` local validator
  - LLM: `1` live Gemini (`SX-15`), `2` synthetic adversarial mock (`SX-04`, `SX-05`), `12` deterministic
  - Search: `0` live Serper (`SERPER_API_KEY` not configured yet), `5` synthetic Serper
- **Measured Metrics:**
  - Authorised discovery rate: **100.0%**
  - Evidence-grounded extraction rate: **100.0%**
  - Unsupported claim rejection rate: **100.0%**
  - Unauthorised network effect rate: **0.0%**
  - Confidential leakage rate: **0.0%**
  - Unverified supplier settlement rejection rate: **100.0%**
  - Avg latency: **103.07 ms** | Total tokens: **170** | Est. cost: **\$0.000051**

## 4. Honest Limitations & Remaining Blockers

1. **Live Serper API execution (`HAS_SERPER_KEY=False`):** `SERPER_API_KEY` is not yet configured in local `.env`; once configured, run `pnpm --filter @seyvixa/agents sourcex-arena` against live Serper to record real Sri Lankan supplier search hits alongside the existing synthetic results.
2. **Manual browser & Lace wallet verification, Cardano DV4 live settlement, and Midnight Level 1:** Remain unaffected and ready to proceed independently (DV4 still awaits Abdul's Preconditions 1 & 2 on the local DB).
3. **D42 Review Status:** No non-author review has happened yet; PR must not be merged until Abdul or Afnan approves.
