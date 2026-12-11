# Live Optional AI & Search Integrations Audit (B3)

- **Date:** 2026-12-11 (UTC `00:56`)
- **Branch:** `chore/pending-tasks-closeout`
- **Credentials:** Loaded strictly from local `.env` at runtime; zero API keys, bearer tokens, or private procurement budgets were logged or committed.

## 1. Live Gemini `TRUST_RAG` Advisory Ranking (`apps/api/src/trust-rag-advisory.ts`, D80 / D82)

- **Provider:** `loadGeminiProviderFromEnv()` (`GEMINI_API_KEY` present)
- **Observed redacted result:**
  ```json
  {
    "status": "NO_PROPOSAL",
    "label": "LIVE AI",
    "execution_mode": "gemini_live",
    "model": "gemini-3-flash-preview",
    "quotes_considered": 2,
    "recommended_supplier_id": null,
    "injection_signals_detected": 0
  }
  ```
- **Verification:** Confirmed live Gemini API call succeeded (`execution_mode: "gemini_live"`, `model: "gemini-3-flash-preview"`, provenance badge `"LIVE AI"`), while gateway-side rules remained authoritative (no proposal or execution ticket created; fail-closed `NO_PROPOSAL` when supplier verification status was not `VERIFIED`).

## 2. Live Serper SourceX Supplier Discovery (`services/connectors/src/serper-search.ts`)

- **Provider:** `createSerperSearchClient({ apiKey: process.env.SERPER_API_KEY })` (`SERPER_API_KEY` present)
- **Query:** `hotel bath towels wholesale supplier Colombo` (`country: "lk"`)
- **Observed redacted result:**
  ```json
  {
    "provider": "serper",
    "sanitized_query": "hotel bath towels wholesale supplier Colombo",
    "country": "lk",
    "retrieved_at": "2026-12-11T00:56:16.812Z",
    "cached": false,
    "hit_count": 5,
    "sample_domains": [
      "www.facebook.com",
      "www.go4worldbusiness.com",
      "www.facebook.com",
      "www.facebook.com",
      "crownhomelinen.com"
    ]
  }
  ```
- **Verification:** Confirmed live Serper search returned 5 real Sri Lankan results with `cached: false` and a real UTC retrieval timestamp, with private procurement budgets excluded from the outbound query.
