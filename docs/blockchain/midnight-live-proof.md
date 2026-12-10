# SEYVIXA TrustOS — Midnight Privacy Verification & Live Proof Plan

## Current Architecture Status

| Component | Path | Status |
|---|---|---|
| Compact Eligibility Contract | `contracts/midnight/eligibility/supplier_eligibility.compact` | **IMPLEMENTED** — Local unit tests (`supplier_eligibility.test.mjs`, `issuer_seed.test.mjs`) pass. |
| Preview Deployment Script | `contracts/midnight/eligibility/deploy-preview.mjs` | **IMPLEMENTED** — Targets Midnight Preview network. |
| Gateway Preview GraphQL Verifier | `apps/api/src/supplier-verify.ts` (`createMidnightPreviewVerifier`) | **VERIFIED (Unit/Integration)** — Queries Preview GraphQL `transactions(offset: { hash })`, verifies `contractActions.address`, issuer allowlist, credential expiry, and public state (`last_verified_supplier`, `last_challenge_nonce`), failing closed on mismatch or error. |
| Challenge-Response & Anti-Replay | `POST /api/suppliers/:id/verify` (`0006_midnight_verifications.sql`) | **VERIFIED** — Single-use 5-minute nonce bound to `(procurement_id, supplier_id)`, atomic consumption, append-only `midnight_verifications` evidence table. |
| Level 2 Honest Fallback | `apps/api/src/supplier-verify.ts` | **VERIFIED** — Explicitly labelled `LEVEL 2 — Simulated verification` whenever `MIDNIGHT_INDEXER_URL` or `MIDNIGHT_CONTRACT_ADDRESS` is unset. |
| Live Preview Network Proof | Midnight Preview Testnet | **CONFIGURATION REQUIRED** — Blocked by missing deployed `MIDNIGHT_CONTRACT_ADDRESS`, live `MIDNIGHT_INDEXER_URL`, and funded Preview wallet / local proof server. |

## Privacy Guarantee Demonstrated

- **Publicly verifiable on-chain / in audit log:** Eligibility result (`eligible`), `contract_address`, `tx_hash`, `challenge_nonce`, `verification_level` (`LEVEL_1` vs `LEVEL_2`), and `verified_at`.
- **Never exposed on-chain:** Supplier tax certificates, financial statements, business registration documents, internal LKR procurement budgets, or owner identity.

## Exact Steps to Complete Live Midnight Preview Deployment (Human Operator)

1. Fund a Midnight Preview wallet with test DUST/tNIGHT via the official Midnight Preview faucet.
2. Start the official Midnight proof server locally (`docker run` per Midnight SDK docs).
3. Deploy `supplier_eligibility.compact` via `node contracts/midnight/eligibility/deploy-preview.mjs` and record the resulting contract address.
4. Set in server-side `.env` (never commit):
   - `MIDNIGHT_INDEXER_URL=<official Preview GraphQL endpoint>`
   - `MIDNIGHT_CONTRACT_ADDRESS=<deployed contract address>`
5. Restart `@seyvixa/api` and run `node tools/verify-demo-readiness.mjs` to confirm `midnight_preview_level1: CONFIGURED (Level 1 Preview)`.
6. Execute `POST /api/suppliers/:id/verify` (challenge issuance → ZK proof submission → Level 1 verification) and archive the real Preview `tx_hash`.
