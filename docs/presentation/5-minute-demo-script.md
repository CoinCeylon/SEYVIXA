# SEYVIXA TrustOS — Level 3 Live Demo Script (5 Minutes)

## Pre-Demo Check (30 seconds before stage)
Run `node tools/verify-demo-readiness.mjs` to confirm PostgreSQL, Gateway API (`:4000`), Connectors (`:4100`), and Web (`:3000`) are `READY` and note exact live vs. fallback integration labels.

## Minute-by-Minute Script

- **0:00–0:45 — Problem & 5-Layer Architecture (`/workspace` + Guided Demo Mode)**
  - State the core message: *AI-powered procurement trust infrastructure with non-bypassable human authority.*
  - Open **Guided Demo Mode** (`Start Guided Tour`) in `/workspace` to show the 5 layers cleanly without hiding any technical depth.
- **0:45–1:45 — Intelligence & Tamper Resistance (`/workspace` & `/ai/quoteshield`)**
  - Submit a procurement request (English, Tamil, or Sinhala) via IntentGuard.
  - Show SourceX supplier discovery results with honest provenance badges (`LIVE AI` / `CACHED` / `DETERMINISTIC FALLBACK`).
  - Show QuoteShield's four distinct verdicts (`Verified`, `Suspicious`, `Invalid`, `Unverified`) backed by Ed25519 signatures.
- **1:45–2:45 — Policy Gateway, BudgetGuard & ActionTwin (`/trust` & `/ai/actiontwin`)**
  - Show least-privilege agent grants and an automatic `DENY` (`RESOURCE_OUT_OF_SCOPE`) in the immutable Decision Log.
  - Show BudgetGuard's `Internal Ledger` row-locked reservation (`LKR` strictly separated from `tADA`).
  - Show ActionTwin's persistent **`SIMULATED — NOT EXECUTED`** banner proving dry-run simulation never touches real funds.
- **2:45–3:45 — Owner Approval, Midnight Privacy & Cardano Escrow (`/settlement`)**
  - Show explicit owner approval bound to exact `quote_hash`, `amount_lkr`, and `recipient` (TOCTOU-revalidated at execution time).
  - Show Midnight supplier eligibility card with honest Level 1 / Level 2 labels and public vs. private field separation.
  - Show Cardano Preprod escrow lifecycle (`CREATED → FUNDED → SUPPLIER_ACKNOWLEDGED → DELIVERY_CONFIRMED → RELEASED` + dispute/refund paths) and signed `receipt.v0`.
- **3:45–5:00 — Commercial Path & Q&A**
  - Present the 6-week shadow-mode institutional pilot (`docs/business/pilot-program.md`) and honest validation roadmap—zero fabricated traction, 100% verifiable engineering.
