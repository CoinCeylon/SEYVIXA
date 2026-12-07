# SEYVIXA TrustOS — QuoteShield AI Evidence & Security Verification

**Branch:** `feat/divejikan/quoteshield-ai`  
**Approval decisions implemented:** `AQT4`, `AQT5`, `AQT6`, `AQT7` (Phase A explicitly approved by Abdul; PR #159 ActionTwin AI merged into `development` at `d9eef63` prior to starting QuoteShield)  
**Blueprint references:** §4.3, §6.1, §6.2, §6.5, §6.8, §7, §8, §9, §13  
**Scope:** Genuine Ed25519 supplier quotation signatures, authenticated proof-of-possession key enrolment/rotation/revocation, append-only immutable quotation revisions, `(quote_id, quote_revision, quote_hash)` action binding, deterministic commercial fraud & prompt-injection detection, and integration with ActionTwin AI & Screen 2 (`/trust`). All six AI capabilities are frozen following final acceptance.

---

## 1. Architecture & Cryptographic Guarantees (`AQT4`–`AQT6`)

- **Additive Migration (`apps/api/migrations/0003_quoteshield_ai.sql` — `AQT5`):**
  - `supplier_key_challenges`: single-use 5-minute proof-of-possession challenges for supplier signing-key enrolment and rotation.
  - `supplier_signing_keys`: Ed25519 SPKI public keys + SHA-256 32-byte key fingerprint + `key_id` (`supkey_<fp16>`) + immutable identity trigger (`supplier_signing_keys_immutable_trg`, which also prevents reactivating a `REVOKED` key).
  - `quote_revisions`: append-only immutable quotation revision log with `quote_revisions_append_only_trg` (`BEFORE UPDATE OR DELETE` raises an exception).
  - Additive nullable columns on `actions`: `quote_id`, `quote_revision`, `quote_hash`, protected by the extended `actions_immutable_fields()` trigger. Existing rows and unsigned legacy quotations remain 100% compatible.
- **Zero-Dependency Ed25519 Cryptography & CLI (`apps/api/src/quote-shield.ts`, `tools/enroll-supplier-key.mjs` — `AQT4`):**
  - Uses Node built-in `node:crypto` Ed25519 (`generateKeyPairSync`, `createPublicKey`, `createPrivateKey`, `sign`, `verify`) over RFC 8785 JCS canonical JSON (`seyvixa-quote-v1` and `seyvixa-supplier-key-enrol-v1` domains).
  - `tools/enroll-supplier-key.mjs` supports `keygen`, `challenge`, `enroll`, `rotate`, and `revoke` without introducing any public HTTP enrolment route.
- **Gateway, ActionTwin AI & Screen 2 Integration (`apps/api/src/actions.ts`, `app.ts`, `action-twin.ts`, `apps/web/app/components/ActionTwinPanel.tsx`, `ApprovalPanel.tsx`, `trust/page.tsx`):**
  - `POST /api/quotes` automatically verifies and appends an immutable `quote_revisions` record.
  - `POST /api/actions/evaluate` (`PROPOSE_PURCHASE` / `ESCROW_LOCK`) re-verifies QuoteShield-signed quotes against live `supplier_signing_keys` and `suppliers.payee_address`, requires exact `(quote_id, quote_revision, quote_hash)` binding, and writes them immutably onto `actions`.
  - `GET /api/procurements/:id` exposes separate verified `quote_authenticity` evidence (`QuoteShield Cryptographic & Fraud Evidence (separate from receipt.v0)`), preserving `receipt.v0` and `tools/verifier` untouched (`AQT6`).
  - `ActionTwin AI` integrates `verifyStoredQuoteReadOnly` into `quotation_integrity` (pure read-only `SELECT`s) and marks tampered, revoked-key, expired, payee-mismatched, or prompt-injected quotes `WOULD_DENY`.
  - Screen 2 (`ActionTwinPanel` + `ApprovalPanel`) displays QuoteShield verification status (`VERIFIED Ed25519`, `UNSIGNED`, `REVOKED_KEY`, `FAILED`, `EXPIRED`), risk level, key ID, revision number, `quote_hash`, fraud alerts, and automatically sends `(quote_revision, quote_hash)` when evaluating verified signed quotes.

---

## 2. Security Test Coverage (`QS-01..QS-20`, Combined TrustArena & `QS-UI-01..QS-UI-02`)

| Check ID | Scope & Assertion Verified | Result | Test File |
|---|---|---|---|
| `QS-01`, `QS-02` | Ed25519 PoP enrolment rejects invalid signatures & challenge replay; key rotation & irreversible revocation enforced by DB trigger | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-03`, `QS-04`, `QS-13` | Signed quote stores append-only `quote_revisions` row (DB trigger blocks `UPDATE`/`DELETE`), exposes separate `quote_authenticity` evidence, enforces `(quote_id, quote_revision, quote_hash)` binding on `evaluate`, and locks `actions.quote_hash` immutably | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-05`, `QS-06`, `QS-07` | 1-byte signature tamper, cross-supplier key impersonation, and post-submission key revocation are caught by both gateway `evaluate` (`400`) and ActionTwin `simulate` (`WOULD_DENY`) | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-08`–`QS-12` | Expired quote (`QUOTE_EXPIRED`), payee substitution (`QUOTE_PAYEE_MISMATCH`), BigInt arithmetic drift (`QUOTE_ARITHMETIC_MISMATCH`), prompt injection (`QUOTE_PROMPT_INJECTION_DETECTED`), and >200% budget price anomaly (`QUOTE_PRICE_ANOMALY`) detected | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-14` | Legacy unsigned quotations remain backwards-compatible for suppliers with no enrolled key while transparently labeled `UNSIGNED` | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-15` | Downgrade-to-unsigned bypass blocked: once a supplier has an enrolled signing key, unsigned quotes are rejected (`400` at `evaluate`, `WOULD_DENY QUOTE_UNSIGNED` in ActionTwin) | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-16`, `QS-17` | Execution-time TOCTOU enforcement: key revocation or quote expiry between `evaluate` and `execute` is refused at `POST /api/actions/execute` (`409 ACTION_NOT_EXECUTABLE`, zero executor calls) | PASS | `apps/api/src/quote-shield.test.ts` |
| `QS-18`, `QS-19`, `QS-20` | Cross-procurement replay rejected (`QUOTE_PROCUREMENT_MISMATCH`), multi-revision append-only workflow supersedes rev 1 (stale binding refused), and rev 2 executes end-to-end (`evaluate -> execute SUCCEEDED`) | PASS | `apps/api/src/quote-shield.test.ts` |
| `QuoteShield Arena` | Combined TrustArena benchmark (`QSA-01..QSA-08`: 8/8 pass, 0% unauthorised acceptance, 0% downgrade bypass) alongside Core 25 + SourceX 15 + ActionTwin | PASS | `services/agents/src/trust-arena/quoteshield-scenarios.ts` |
| `QS-UI-01`, `QS-UI-02` | Real TSX render tests verify `VERIFIED Ed25519` badge + separate evidence label and `REVOKED_KEY` / fraud alert banner rendering on Screen 2 | PASS | `apps/web/app/components/actiontwin-render.test.ts` |

---

## 3. Verified Commands & Results

All PostgreSQL tests ran sequentially (`--test-concurrency=1`) against isolated database `seyvixa_ai_tests` after applying `apps/api/migrations/0003_quoteshield_ai.sql` (Node `v26.13.1`, `pnpm 12.23.0`):

- `pnpm -r --if-present typecheck`: **7/7 packages pass** (`shared`, `chain`, `connectors`, `budget`, `agents`, `web`, `api`).
- `pnpm --filter @seyvixa/shared test`: **64/64 pass**.
- `services/budget/src/**/*.test.ts` (`--test-concurrency=1`): **25/25 pass**.
- `@seyvixa/api` (`--test-concurrency=1`): `src/quote-shield.test.ts` **8/8 pass** (covering `QS-01..QS-20`), `src/action-twin.test.ts` **9/9 pass**, `p0-tests/*.test.ts` + `committed-tests/*.test.ts` **30/30 pass** (0 fail).
- `pnpm --filter @seyvixa/connectors test`: **13 pass, 1 skipped** (Windows symlink permission skip), 0 fail.
- `pnpm --filter @seyvixa/agents test`: **33/33 pass** (includes combined TrustArena: Core 25 + SourceX 15 + ActionTwin + QuoteShield 8/8).
- `pnpm --filter @seyvixa/verifier test`: **21/21 pass** (`receipt.v0` & standalone verifier untouched).
- `pnpm --filter @seyvixa/web test`: **124/124 pass** (includes `AT-UI-01..AT-UI-05` & `QS-UI-01..QS-UI-02`).
- `pnpm --filter @seyvixa/web build` (`next build --webpack`): **exited 0**.
- **Demo database migration (`seyvixa`):** Backed up via `pg_dump` (`23955 bytes`) prior to applying `0003_quoteshield_ai.sql` inside a transaction; verified existing counts unchanged (`users: 1, suppliers: 3, procurements: 1, quotes: 3, actions: 0`) and new tables (`quote_revisions`, `supplier_key_challenges`, `supplier_signing_keys`) + `actions` columns (`quote_id`, `quote_revision`, `quote_hash`) present.

---

## 4. Honest Limitations & AI Freeze

- Legacy unsigned quotations remain accepted as `UNSIGNED` **only** for suppliers that have never enrolled a QuoteShield signing key; once a supplier enrols an Ed25519 key, unsigned downgrade attempts are blocked at both `evaluate` and `execute`.
- Per `AQT1` and `AQT7`, upon final D42 acceptance of QuoteShield AI, **all six AI capabilities** (`TrustRAG`, `IntentGuard AI`, `TrustArena`, `SourceX AI`, `ActionTwin AI`, `QuoteShield AI`) are **FROZEN** to preserve Cardano DV4, Midnight Level 1, live SourceX, and final demo priorities.
