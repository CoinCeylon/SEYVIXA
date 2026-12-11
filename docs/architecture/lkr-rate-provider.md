# Real LKR Purchasing-Budget RateProvider Architecture (Workstream 4)

**Live Credential Status:** `BLOCKED — needs credential` (`FX_API_KEY` / `CBSL_API_KEY` are unset in this environment; offline verification uses the explicitly labelled `CACHED`/`EMULATED` recorded-fixture provider).

---

## Candidate Data Sources Evaluated

| Source | Coverage | Terms of Use | Decision |
|---|---|---|---|
| **Central Bank of Sri Lanka (CBSL) Indicative Rates** | Official daily USD/LKR indicative & commercial bank rates | Public informational web tables; automated HTML scraping is fragile and may violate site usage policies without an official feed | Documented as reference benchmark; **do not scrape**. Use only via an authorized JSON feed/mirror if provided. |
| **ExchangeRate-API v6** | 160+ currencies including `USD/LKR` with structured JSON + `time_last_update_unix` | Explicit API key terms (`FX_API_KEY`), clean rate limits, commercial & free tiers | **Selected default live adapter** (`createLiveFxRateProvider`) behind the swappable `RateProvider` interface. |
| **Open Exchange Rates** | Global FX spot rates including `LKR` | API key required, USD base on free tier | Compatible via swappable `RateProvider` adapter. |

---

## Security & Money Correctness Guarantees

1. **Zero Floating-Point Math:** All currency values use currency-tagged integer minor units (`Money<"LKR">` in cents `bigint`, `Money<"USD">` in cents `bigint`, `Money<"tADA">` in lovelace `bigint`). Exchange rates use exact `BigInt` rationals (`numerator / denominator`).
2. **Explicit Rounding Policy:** Spend authorization defaults to `CEIL` (conservative ceiling so budget can never be silently under-reserved); reconciliation supports `HALF_EVEN`, `FLOOR`, and `CEIL`.
3. **Fail-Closed Staleness & Outage:** If `FX_API_KEY` is missing, HTTP returns non-200, the request times out, or `now - fetchedAt > maxAgeMs` (default 15 minutes), `authorizeSpendWithRate()` returns `{ ok: false, status: "UNAVAILABLE" }` and **blocks new spend**. It never silently falls back to a made-up rate.
4. **Honest Provenance:** Every quote carries `provenance: "LIVE" | "CACHED" | "EMULATED" | "SIMULATED"`. Note: Cardano testnet `tADA` still has **no monetary value** and is never presented as LKR payment.

## Setup (When Credentials Are Available)

Set `FX_API_KEY=<your-exchangerate-api-key>` in `.env` (never commit to Git) and wire `createLiveFxRateProvider({ apiKey: process.env.FX_API_KEY })`.
