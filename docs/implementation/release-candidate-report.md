# SEYVIXA TrustOS — Release Candidate Report & Operational Runbook

**Generated:** 2026-12-10  
**Branch:** `feat/divejikan/rc-control-plane-ui-integration` (targeting `development`)  
**Product Identity:** SEYVIXA is an independent **AI Agent Security, Privacy and Financial Commerce Platform** (*"Let AI agents work independently, but never allow them to exceed the authority given by their users"*).

---

## 1. Completion Status Matrix

| Area | Status | Classification | Evidence |
| :--- | :--- | :--- | :--- |
| **PostgreSQL Schema & Migrations (`0001`–`0011`)** | Complete | **Locally Verified** | Local `seyvixa` DB backed up and migrated through `0011_agent_registry.sql`; idempotent re-run confirmed (`0 applied, 11 already applied`). |
| **AI Agent Registry & Centralized Permissions (Backend + UI)** | Complete | **Locally Verified** | 9 owner-session-only `/api/agents*` endpoints + `/security/permissions` Control Plane UI + `10/10` API/concurrency tests + `5/5` web client tests + live 8/8 HTTP E2E smoke test. |
| **Policy Gateway, Signed Grants, Tickets & P0/P1 Controls** | Complete | **Locally Verified** | `395/395` API unit/integration + `46/46` P0/P1 & committed concurrency tests pass. |
| **BudgetGuard, Internal Budget Ledger & Durable Outbox (`0010`)** | Complete | **Locally Verified** | `28/28` `@seyvixa/budget` + `budget-recovery.test.ts` + `workflow-tx-concurrency.test.ts` pass. |
| **All 6 AI Intelligence Modules (`IntentGuard`, `TrustRAG`, `SourceX`, `QuoteShield`, `ActionTwin`, `TrustArena`)** | Complete | **Locally Verified + Live Gemini** | `34/34` `@seyvixa/agents`, `16/16` runnable `@seyvixa/connectors`, `AT-01..15`, `QS-01..20`, `150/150` `@seyvixa/web`; live `gemini-3-flash-preview` `generateStructured()` verified (`ok: true`, `2269ms`). |
| **Cardano Preprod Chain & Escrow Builders** | Implementation Complete | **Externally Verified (Read) / Human Signing Pending** | `38/38` `@seyvixa/chain` tests pass including live Preprod Blockfrost read (`height 5513536`, `epoch 330`). Live lock/release awaits human Lace wallet registration & signing. |
| **Cryptographic Receipts & Independent Verifier** | Complete | **Locally Verified** | `21/21` `@seyvixa/verifier` tests pass (including real Lace CIP-30 `signData` fixture + P0-7 tamper rejection). Live 6-check `VERIFIED` receipt awaits live Preprod lock/release. |
| **SourceX Live Web Search (Serper)** | Code Complete | **Configuration Blocked** | SSRF, DNS-pinning, redirect & byte-cap controls verified; `SERPER_API_KEY` is currently unset in `.env` (honest fallback active). |
| **Midnight Preview Supplier Eligibility** | Level 2 Active | **Simulated / Deployment Pending** | Preview indexer reachable (`HTTP 200`); `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` unset. System honestly reports **Level 2 (Simulated)** and never falsely claims Level 1. |
| **Production Web Build & Typechecks** | Complete | **Locally Verified** | `7/7` workspace `tsc --noEmit` + `next build --webpack` (`30/30` static routes) pass cleanly. |

---

## 2. Automated & Live Verification Evidence

- **Monorepo Typecheck (`pnpm -r --if-present typecheck`):** PASS (7/7 workspaces)
- **Production Web Build (`pnpm --filter @seyvixa/web exec next build --webpack`):** PASS (30/30 routes)
- **Automated Test Totals:** **793 passed, 0 failed, 1 skipped**
  - `@seyvixa/api` (`src`): **395 passed**, 0 failed, 0 skipped
  - `@seyvixa/api` (`p0-tests` + `committed-tests`): **47 passed**, 0 failed, 0 skipped *(includes new 15-scenario real-HTTP + PostgreSQL `multi-agent-security-e2e.test.ts`)*
  - `@seyvixa/budget`: **28 passed**, 0 failed, 0 skipped
  - `@seyvixa/shared`: **64 passed**, 0 failed, 0 skipped
  - `@seyvixa/agents`: **34 passed**, 0 failed, 0 skipped
  - `@seyvixa/connectors`: **16 passed**, 0 failed, **1 skipped** (Windows symlink permission skip)
  - `@seyvixa/chain`: **38 passed**, 0 failed, 0 skipped *(live Blockfrost Preprod status lookup passed)*
  - `@seyvixa/web`: **150 passed**, 0 failed, 0 skipped *(includes 5 new Agent Control Plane client/invariant tests)*
  - `@seyvixa/verifier`: **21 passed**, 0 failed, 0 skipped
- **Cardano Preprod & Midnight Pre-Flight Verifier (`node --env-file-if-exists=.env tools/verify-cardano-preprod-readiness.mjs`):**
  - `cardano_preprod_blockfrost`: `EXTERNALLY_VERIFIED` (`preprod`, block height `5513685`, epoch `330`)
  - `aiken_escrow_validator`: `READY` (`plutus_version: "v3"`, `escrow.escrow.spend`, hash `df0f87a6...`)
  - `receipt_signing_key`: `READY` (`matches_published_public_key: true`, fingerprint `3a21702b...75bba`)
  - `database_wallet_and_supplier_state`: `HUMAN_ACTION_REQUIRED` (`applied_migrations: 11`, `registered_owner_wallets: 0`, `suppliers_with_payee_address: 0`)
  - `midnight_preview`: `LEVEL_2_SIMULATED_FALLBACK` (`indexer_http: 200`, `contract_address_configured: false`)
- **Live HTTP E2E Smoke Test (Real TCP Fastify + Migrated PostgreSQL `0001`–`0011`):**
  1. `POST /api/auth/login` → `200` (`HttpOnly` `sva_session` cookie)
  2. `POST /api/procurements` → `201`
  3. `POST /api/agents` → `201` (`provider_verified: false`, one-time `sva_*` token, `trace_id`)
  4. `PUT /api/agents/:id/permissions` → `400 INVALID_SCOPES` on `payroll.csv`, `200` on valid least-privilege scopes
  5. `POST /api/actions/evaluate` (agent bearer) → `200 ALLOW` (`suppliers/search`) & `200 DENY` (`payroll.csv`)
  6. `POST /api/agents/:id/suspend` → immediate `DENY AGENT_INACTIVE`; `POST /api/agents/:id/reactivate` → `200 ACTIVE`
  7. `POST /api/agents/:id/revoke` → `200 REVOKED`; subsequent `reactivate` → `409 AGENT_REVOKED`
  8. `POST /api/actions/simulate` → `200 READ_ONLY_PREVIEW`

---

## 3. Cardano Preprod Human-Controlled Operational Runbook

Because SEYVIXA enforces strict human-approval boundaries (no private wallet keys in automated scripts, no autonomous transaction signing), the owner completes the final Preprod settlement proof manually:

1. **Ensure Services Are Running:**
   - Terminal 1: `pnpm --filter @seyvixa/connectors start` (`:4100`)
   - Terminal 2: `pnpm --filter @seyvixa/api start` (`:4000`)
   - Terminal 3: `pnpm --filter @seyvixa/web dev` (`:3000`)
2. **Register Owner Lace Preprod Wallet (one-time):**
   - Switch Lace browser wallet to **Cardano Preprod** (test ADA only; Mainnet is rejected).
   - Run `node tools/register-wallet.mjs` and sign the `seyvixa-register-v1` challenge in Lace.
   - Verify `users.owner_address`, `payment_pubkey`, and `payment_key_hash` are populated (do **not** re-run `pnpm seed` afterward).
3. **Configure Supplier Payee Address:**
   - Assign a Preprod testnet `payee_address` (`addr_test1...`) to the target supplier row in `suppliers`.
4. **Execute Lock → Confirm → Release → Verify Receipt:**
   - Sign in at `http://127.0.0.1:3000/login`, create a procurement on `/workspace`, run **Start AI Procurement**, review ActionTwin + QuoteShield on `/trust`, and sign the `ESCROW_LOCK` approval in Lace.
   - On `/settlement`, prepare & sign the Preprod lock tx in Lace, wait for `CONFIRMATION_DEPTH = 3`, then prepare & sign the `ESCROW_RELEASE` tx.
   - Click **Verify Receipt** (and independently verify via `tools/verifier` CLI against published fingerprint `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`).

---

## 4. Known Limitations & Remaining Human Actions

1. **Human Wallet Signing (DV4):** Local `seyvixa` DB has `registered_wallets = 0` and `supplier_payees = 0` awaiting owner Lace Preprod registration.
2. **Serper API Key:** `SERPER_API_KEY` is unset in `.env`; live SourceX web search activates automatically once added.
3. **Midnight Preview Level 1:** `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` is unset; Midnight stays honestly labeled **Level 2 (Simulated)** until the Compact contract is deployed to Preview.
4. **D42 Teammate Review & Release Approval:** Per D42/D73, this RC PR targets `development` and remains **unmerged** for teammate review and explicit release approval before merging into `main`.
