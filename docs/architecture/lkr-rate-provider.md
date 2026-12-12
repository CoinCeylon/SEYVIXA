# Real LKR Purchasing-Budget RateProvider Architecture (Workstream 4)

**Live Credential Status:** `BLOCKED — needs credential` (`FX_API_KEY` / `CBSL_API_KEY` are unset in this environment; offline verification uses the explicitly labelled `CACHED`/`EMULATED` recorded-fixture provider).

---

## Chosen FX Source & Candidate Evaluation

**Chosen FX source:** **`ExchangeRate-API v6`** behind the swappable `RateProvider` interface (`services/budget/src/rate-provider.ts`).

| Source | Coverage | Terms of Use & Commercial Licensing | Decision |
|---|---|---|---|
| **ExchangeRate-API v6** | 160+ currencies including `USD/LKR` with structured JSON + `time_last_update_unix` | Explicit API-key Terms of Use. **Free tier** is attribution-required and limited to 1,500 req/month (non-commercial / prototyping); **commercial production use requires a paid Pro or Business plan** under ExchangeRate-API's commercial terms. | **Selected default live adapter** (`createLiveFxRateProvider`). Swappable via `RateProvider`. |
| **Central Bank of Sri Lanka (CBSL) Indicative Rates** | Official daily USD/LKR indicative & commercial bank rates | Public informational web tables; automated HTML scraping is fragile and must not be done against site ToS without an authorized feed. | **Possible independent cross-check / sanity bound** (compare live FX quote against official daily CBSL indicative rate to flag outlier FX feed spikes; never scrape against ToS). |
| **Open Exchange Rates** | Global FX spot rates including `LKR` | API key required; paid tier needed for non-USD base and commercial SLA. | Compatible alternative via swappable `RateProvider`. |

---

## Plan Update Frequency & Matching Staleness Threshold

`maxAgeMs` **MUST** match the update cadence of the subscribed `ExchangeRate-API v6` plan so the fail-closed staleness guard does not falsely reject valid rates (or silently accept stale ones):

| ExchangeRate-API v6 Plan | Upstream Update Cadence | Recommended `maxAgeMs` Staleness Threshold | Commercial Use Permitted? |
|---|---|---|---|
| **Free / Standard** | Once every **24 hours** | `25 * 60 * 60 * 1000` (**25 hours**, allowing 1h buffer) | Free: prototyping/attribution only; Standard/Paid: commercial |
| **Pro** | Once every **1 hour** | `90 * 60 * 1000` (**90 minutes**) | Yes (paid commercial tier) |
| **Business** | Every **5 minutes** | `15 * 60 * 1000` (**15 minutes** — current code default `DEFAULT_MAX_RATE_AGE_MS`) | Yes (paid commercial tier) |

---

## Key Custody & Security Guarantees

1. **Server-Side Only Custody:** `FX_API_KEY` is read **strictly on the backend server** (`process.env.FX_API_KEY`) and MUST NEVER be prefixed with `NEXT_PUBLIC_`, shipped to `apps/web`, logged, or committed to Git.
2. **Zero Floating-Point Math:** All currency values use currency-tagged integer minor units (`Money<"LKR">` in cents `bigint`, `Money<"USD">` in cents `bigint`, `Money<"tADA">` in lovelace `bigint`). Exchange rates use exact `BigInt` rationals (`numerator / denominator`).
3. **Explicit Rounding Policy:** Spend authorization defaults to `CEIL` (conservative ceiling so budget can never be silently under-reserved); reconciliation supports `HALF_EVEN`, `FLOOR`, and `CEIL`.
4. **Fail-Closed Staleness & Outage:** If `FX_API_KEY` is missing, HTTP returns non-200, the request times out, or `now - fetchedAt > maxAgeMs`, `authorizeSpendWithRate()` returns `{ ok: false, status: "UNAVAILABLE" }` and **blocks new spend**. Never silently falls back to a made-up rate.
5. **Honest Provenance:** Every quote carries `provenance: "LIVE" | "CACHED" | "EMULATED" | "SIMULATED"`. Note: Cardano testnet `tADA` still has **no monetary value** and is never presented as LKR payment.
