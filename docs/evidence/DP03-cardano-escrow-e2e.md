# DP03 — Cardano Preprod Escrow End-to-End Completion Evidence

**Date:** 2026-12-08  
**Branch:** `feat/divejikan/cardano-escrow-e2e`  
**Network:** Cardano Preprod (`CARDANO_NETWORK=preprod`, `CONFIRMATION_DEPTH=3`, `ESCROW_AMOUNT_TADA=5.000000`)  
**Prototype Boundary:** Buyer-controlled prototype escrow on Cardano Preprod testnet. Test ADA has no monetary value. Simulated LKR budgets are never converted to tADA.

---

## 1. Architecture & Security Completion

Preserved the existing Aiken Plutus V3 validator (`contracts/cardano/validators/escrow.ak`, script address `addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0`), Mesh transaction builders (`@seyvixa/chain`), CIP-30 wallet signing flow, and Policy Gateway execution controls while closing the remaining end-to-end gaps:

1. **Duplicate Escrow Creation Guard (`apps/api/src/escrow-prepare.ts`, `apps/api/src/chain-actions.ts`):**
   - Both `prepareEscrowLock` (`POST /api/escrows`) and `inspectForTransition` (`POST /api/actions/execute`) now fail closed (`409 ACTION_NOT_EXECUTABLE`) if the procurement already has an `ESCROW_LOCK` action in `EXECUTING`, `UNKNOWN`, or `SUCCEEDED`.
2. **Authoritative 9-State Escrow Lifecycle & On-Demand Preprod Reconciliation (`packages/shared/src/escrow-lifecycle.ts`, `apps/api/src/escrow-lifecycle.ts`, `apps/api/src/app.ts`):**
   - Added strict Zod contract `escrowLifecycleSummarySchema` covering all 9 lifecycle states:
     1. `AWAITING_WALLET_CONNECTION`
     2. `AWAITING_BUYER_AUTHORIZATION`
     3. `TRANSACTION_SUBMITTED`
     4. `AWAITING_BLOCKCHAIN_CONFIRMATION`
     5. `ESCROW_LOCKED`
     6. `AWAITING_RELEASE_AUTHORIZATION`
     7. `RELEASED`
     8. `REFUNDED`
     9. `FAILED`
   - Added owner-session-only `POST /api/procurements/:id/escrow/reconcile` (`401` for unauthenticated/agent tokens, `404` for cross-owner procurements) reconciling open `EXECUTING`/`UNKNOWN` actions against Cardano Preprod via `reconcileAction` and `getTxStatus`, and exposing `escrow_lifecycle` on `GET /api/procurements/:id`.
   - Enforces `verified_on_chain = false` until Cardano Preprod confirms the transaction; wallet signature alone is never treated as completed settlement.
3. **Screen 3 Settlement & Proof Centre Dashboard (`apps/web/app/components/EscrowLifecycleTracker.tsx`, `apps/web/app/components/CardanoEscrowCard.tsx`, `apps/web/lib/dv3-flows.ts`):**
   - Renders the complete 9-state ordered lifecycle tracker (`aria-current="step"`), network badge (`PREPROD`), locked amount (`tADA`), validator script address, escrow UTxO reference, buyer address, supplier payee address, lock & settlement transaction hashes, confirmation count & block height, Cardanoscan Preprod explorer links, failure alerts, and an on-demand **Reconcile with Preprod** button.

---

## 2. Live Cardano Preprod On-Chain Verification (Blockfrost, 2026-12-08)

Verified directly against live Cardano Preprod via `@seyvixa/chain` `getTxStatus` using the server-side `BLOCKFROST_PROJECT_ID` for the existing Aiken Plutus V3 validator (`addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0`):

| Path | Transaction ID | Cardanoscan Preprod Explorer | Block Height | Live Confirmations | Status |
|---|---|---|---|---|---|
| **Escrow A — Lock** (T6.4) | `81d0df508315e3dc2d7a160d0f524dc9a07c146ed8deb8258edf65b637f947c8` | [View Tx](https://preprod.cardanoscan.io/transaction/81d0df508315e3dc2d7a160d0f524dc9a07c146ed8deb8258edf65b637f947c8) | `5462783` | `42,780` | **Confirmed** |
| **Escrow A — Release** (T6.4) | `f29ebca4216fd1d0ece8167a4a868555afded85a8c3a7637fdd8b58baa279a74` | [View Tx](https://preprod.cardanoscan.io/transaction/f29ebca4216fd1d0ece8167a4a868555afded85a8c3a7637fdd8b58baa279a74) | `5462832` | `42,731` | **Confirmed** |
| **Escrow B — Lock** (T6.5) | `b4d6d175506d410e68c9d2b0b2d31c247fcd52c4cd0297ded643739c3e9216c2` | [View Tx](https://preprod.cardanoscan.io/transaction/b4d6d175506d410e68c9d2b0b2d31c247fcd52c4cd0297ded643739c3e9216c2) | `5480834` | `24,729` | **Confirmed** |
| **Escrow B — Post-Deadline Refund** (T6.5) | `8769fed22773ba1fe896d647b3b12e2896e11f03f4ad7c6050db26161237bcb4` | [View Tx](https://preprod.cardanoscan.io/transaction/8769fed22773ba1fe896d647b3b12e2896e11f03f4ad7c6050db26161237bcb4) | `5480844` | `24,719` | **Confirmed** |

---

## 3. Automated Test & Build Results

| Suite / Check | Result | Notes |
|---|---|---|
| `pnpm -r --if-present typecheck` | **PASS (7/7)** | All 7 workspace packages |
| `pnpm --filter @seyvixa/shared test` | **PASS (64/64)** | Includes `escrowLifecycleSummarySchema` & `procurementDetailResponseSchema` |
| `pnpm --filter @seyvixa/chain test` | **PASS** | Lock/release/refund CBOR builders, inspector, reconciliation, and live Preprod read-only status check |
| `pnpm --filter @seyvixa/web test` | **PASS (135/135)** | Includes `CE-UI-01..CE-UI-02` real SWC TSX render tests for all 9 lifecycle stages |
| `pnpm --filter @seyvixa/web build` | **PASS** | `next build --webpack` compiled and pre-rendered all routes |
| PostgreSQL API Cardano Suites (`escrow-lifecycle.test.ts`, `escrow-prepare.test.ts`, `chain-actions.test.ts`) | **PASS (31/31)** | Full 9-state lifecycle transitions, duplicate lock prevention (`409`), owner-session auth (`401`/`404`), unconfirmed-signature guard, real Mesh CBOR inspection, and reconciliation |

---

## 4. Remaining Limitations (Honest Disclosure)

1. **Owner-Signed Browser Submission Required for Brand-New Preprod Transactions:** The server never holds buyer private keys or seed phrases. While the existing Aiken validator Lock, Release, and Refund transactions above are live-confirmed on Cardano Preprod and every gateway prepare/inspect/reconcile path is verified against PostgreSQL + Blockfrost, submitting a brand-new gateway-bound transaction requires an interactive Lace/Eternl CIP-30 wallet signature from the registered owner in the browser on Screen 2/3.
2. **Buyer-Controlled Prototype Scope:** Per Blueprint §6.5 & §13, the Aiken validator enforces buyer signature + supplier payout (Release) or buyer signature + strictly-after-deadline validity interval (Refund) on Cardano Preprod testnet with valueless test ADA.
