# E2E Receipts, Adversarial Agents, and Midnight Preview Verifier Evidence

**Date:** 2026-12-01  
**Branch:** `feat/divejikan/e2e-receipts-agents-midnight`  
**Owner:** Divejikan (approved by Abdul within Blueprint v4.4 scope)

## 1. Scope & Blueprint v4.4 Compliance

All changes strictly stay within Blueprint v4.4:
- **Two agents:** Procurement Agent + deterministic rules-based Finance Agent (`services/agents`).
- **Three screens:** `/workspace`, `/trust`, `/settlement` (`apps/web`).
- **Zero new HTTP endpoints, tables, screens, or dependencies:**
  - Idempotent automatic receipt generation hooks into existing settlement reconciliation (`ESCROW_RELEASE` / `ESCROW_REFUND` → `SUCCEEDED`) via `ensureSettlementReceipts`.
  - Downloadable privacy-minimised signed receipt JSON (`verification_receipt`, `null` for `full` view) and explicit offline vs online `verification_breakdown` are returned on the existing owner-scoped `GET /api/receipts/:id/verify` route.
  - Midnight Preview verification plugs into the existing `POST /api/suppliers/:id/verify` route via `createMidnightPreviewVerifier`.

## 2. Offline vs Online Verification Separation

`GET /api/receipts/:id/verify` and Screen 3 (`ReceiptCard.tsx`) explicitly separate:
1. **Offline Signature Verification (Checks 1–2):** Ed25519 receipt signature against the published key fingerprint + owner CIP-30 `COSE_Sign1` approval signature.
2. **Online Cardano Preprod Verification (Checks 3–5):** Escrow lock UTxO on-chain, `action_commitment` hash match with stored salt, and settlement (`release`/`refund`) spend & signer check.
3. **Midnight Reference (Check 6):** Separate from Cardano verification; stays honestly labelled as Level 2 (`"Midnight toolchain demo (example contract). Supplier eligibility is simulated."` per `DECISIONS.md` `T5.4-R`) unless a live Midnight Preview indexer verifies a real deployed eligibility contract transaction (which alone upgrades to Level 1: `"Midnight eligibility proof (simulated issuer)"`).

## 3. Observed Test, Typecheck, and Build Results

Run on Windows with pinned Node `v26.13.1` and pnpm `12.23.0` (`E:\My Learning Projects\SEYVIXA\SEYVIXA-E2E`):

| Command | Result | Details |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | `packages/shared`, `services/chain`, `services/connectors`, `services/budget`, `services/agents`, `apps/web`, `apps/api` |
| `node --test apps/api/src/receipts.test.ts apps/api/src/supplier-verify.test.ts apps/api/src/config.test.ts apps/api/src/escrow-prepare.test.ts` | **PASS (24/24)** | Covers idempotent `ensureSettlementReceipts`, `verification_receipt` privacy stripping (`null` on `full` view), offline/online `verification_breakdown`, honest Level 2 Midnight label, fail-closed missing nonce/expiry, and mocked Midnight Preview Level 1 upgrade |
| `pnpm --filter @seyvixa/agents test` | **PASS (16/16)** | Includes new `adversarial-e2e.test.ts` (Supplier C `payroll.csv` prompt injection → `DENY: RESOURCE_OUT_OF_SCOPE`, Supplier A LKR 70,000 `ALLOW`, concurrent LKR 65,000 overspend → `DENY: BUDGET_EXCEEDED`) |
| `pnpm --filter @seyvixa/web test` | **PASS (98/98)** | Includes Screen 1–3 TSX render tests, CIP-30 wallet helpers, and label/no-conversion audits |
| `pnpm --filter @seyvixa/web build` | **PASS** | `next build --webpack` compiled and prerendered `/`, `/workspace`, `/trust`, `/settlement` cleanly |
| `pnpm --filter @seyvixa/shared test` | **PASS (64/64)** | Canonical JSON, HMAC grant tags, Zod schemas, typed API client |
| `pnpm --filter @seyvixa/chain test` | **PASS (37/38, 1 skipped)** | 1 live Preprod status lookup skipped because `BLOCKFROST_PREPROD_API_KEY` is not placed in the worktree `.env` |
| `pnpm --filter @seyvixa/verifier test` | **PASS (21/21)** | Includes offline Lace CIP-30 fixture and P0-7 tamper rejection (`REJECTED`) |
| `pnpm --filter @seyvixa/connectors test` | **PASS (7/8, 1 skipped)** | 1 symlink test skipped on Windows symlink permissions |

## 4. What Was NOT Run (Honest Gaps)

No simulated result is presented as real. The following were **not** executed in this run:

1. **Full PostgreSQL-backed `@seyvixa/api` integration & P0/P1 suite (`apps/api/p0-tests/`, `committed-tests/`, DB-backed `src/*.test.ts`):** Docker Desktop's Linux engine pipe (`//./pipe/dockerDesktopLinuxEngine`) did not come online on this Windows host during this run, so PostgreSQL (`127.0.0.1:5432`) was unreachable. Must be run on a host with PostgreSQL running before merge.
2. **Live Midnight Preview contract deployment & real ZK proof verification:** `compactc` / `compact` CLI, the Midnight proof server, and a funded Preview tDUST wallet are not installed on this Windows host, and `contracts/midnight/eligibility/managed/` is absent. Therefore, the gateway defaults to honest Level 2 (`simulated_fallback`) until Afnan compiles/deploys `supplier_eligibility.compact` to Midnight Preview and sets `MIDNIGHT_INDEXER_URL` + `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS`.
3. **Live Cardano Preprod DV4 Escrow A lock/release & live six-check `VERIFIED` receipt:** Remains blocked on DV4 Preconditions 1 & 2 (Abdul registering the demo owner wallet and setting supplier `payee_address` values).
4. **Live manual browser click-through & live LLM agent run against Docker Compose stack:** Pending PostgreSQL + live gateway startup.
