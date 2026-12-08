# DP04 — Midnight Preview Supplier Eligibility Verification Evidence

**Date:** 2026-12-08  
**Branch:** `feat/divejikan/midnight-preview-verification`  
**Contract:** `contracts/midnight/eligibility/supplier_eligibility.compact`  
**Preview GraphQL Indexer:** `https://indexer.preview.midnight.network/api/v4/graphql`

---

## 1. Compact Contract & Gateway Verification Review

1. **Compact Contract (`contracts/midnight/eligibility/supplier_eligibility.compact`):**
   - Private witnesses: `get_supplier_credential(): SupplierCredential` (`subject_id`, `credential_id`, `issue_date`, `expiry_date`) and `get_issuer_commitment(): Bytes<32>`.
   - Public ledger outputs: `allowlisted_issuer_ref`, `last_verified_supplier`, `last_challenge_nonce`.
   - In-circuit assertions: subject binding (`cred.subject_id == supplier_id`), issuer allowlist (`issuer_ref == allowlisted_issuer_ref`), expiry (`cred.expiry_date >= verification_date`), and single-use challenge disclosure (`last_challenge_nonce = disclose(challenge)`).
2. **Gateway Verifier Hardening (`apps/api/src/supplier-verify.ts`, `app.ts`, `main.ts`):**
   - `createMidnightPreviewVerifier`: Queries the Midnight Preview GraphQL indexer with `AbortController` timeout (default 8s), validates 64-hex `tx_hash` (never trusting bare `{ verified: true }`), enforces exact contract address matching, validates issuer & expiry metadata when provided, verifies both `supplier_id` and single-use `challenge_nonce` in the contract's public ledger state, and fails closed on HTTP error, timeout, or unreachable indexer.
   - `MIDNIGHT_REQUIRE_LIVE_PREVIEW=true` fails closed (`MIDNIGHT_PREVIEW_UNAVAILABLE`) when live Preview configuration is absent instead of silently falling back to Level 2.
   - `apps/api/migrations/0006_midnight_verifications.sql`: Additive append-only table `midnight_verifications` (DB trigger blocks `UPDATE`/`DELETE`) persisting every verification attempt and surfaced via `midnight_verifications` on `GET /api/procurements/:id`.
3. **Dashboard Enhancement (`apps/web/app/components/MidnightCard.tsx`, `apps/web/app/settlement/page.tsx`):**
   - Displays supplier identity, credential issuer, credential expiry, verification level with exact honest labels (**`LEVEL 1 — Midnight Preview verified`** vs **`LEVEL 2 — Simulated verification`**), Preview transaction hash, contract address, verification timestamp, verification result, and `role="alert"` failure reason.

---

## 2. Live Midnight Preview Indexer Probe (2026-12-08)

Read-only GraphQL query `{ block { height hash } }` against `https://indexer.preview.midnight.network/api/v4/graphql`:

```json
{"data":{"block":{"height":454738,"hash":"6c5b392b33b14516d6a3dff741d3b4ab770333c3cc8c70174a5375592b4ba00b"}}}
```

- **HTTP Status:** `200 OK` — Midnight Preview indexer is live and reachable.
- **Deployed Contract Status (Honest Disclosure):** `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` is not yet configured in `.env`, and the Linux/WSL2 `compact` CLI (`0.5.3` / `0.36.0`), Proof Server (`midnightntwrk/proof-server:9.0.2`), and funded Preview `tDUST` wallet are not provisioned on this Windows host. Therefore, no fabricated Level 1 deployment or transaction is claimed; the gateway remains honestly labeled **`LEVEL 2 — Simulated verification`** until `supplier_eligibility.compact` is compiled and deployed to Preview and `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` is set in `.env`.

---

## 3. Automated Verification Results

| Suite / Check | Result | Coverage |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | All 7 workspace packages |
| `pnpm --filter @seyvixa/shared test` | **PASS (64/64)** | Includes `midnightVerificationEvidenceSchema` & `procurementDetailResponseSchema` |
| `pnpm --filter @seyvixa/web test` | **PASS (137/137)** | Includes `MN-UI-01..MN-UI-02` verifying Level 1 vs Level 2 honest labels & failure alerts |
| `pnpm --filter @seyvixa/web build` | **PASS** | `next build --webpack` compiled and pre-rendered all routes |
| PostgreSQL API Midnight Suites (`midnight-preview.test.ts` + `supplier-verify.test.ts`) | **PASS (18/18)** | Valid Level 1 Preview proof + append-only DB trigger, boolean `verified: true` spoof rejection, expired credential, wrong issuer, `SUPPLIER_MISMATCH`, `PROCUREMENT_MISMATCH`, `CHALLENGE_ALREADY_USED` replay, wrong contract address, HTTP 503 & timed-out indexer fail-closed, and `MIDNIGHT_REQUIRE_LIVE_PREVIEW=true` |
