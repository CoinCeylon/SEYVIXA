# Cardano Preprod Live Refund Runbook (Workstream 1)

**Status:** `BLOCKED — needs funded Preprod wallet + human signature` (no automated signing mnemonic is stored in `.env` or CI; owner signing uses Lace CIP-30 on Cardano Preprod).  
**Important Honesty Distinction:** A manual validator script (`contracts/cardano/scripts/execute-refund.mjs`) proves the Aiken Plutus V3 validator accepts a refund spend on Preprod, **NOT** that the SEYVIXA Gateway managed the refund end-to-end. Gateway-managed live refund execution remains `BLOCKED` until executed through `POST /api/actions/evaluate` → `POST /api/escrows/:id/refund` → CIP-30 wallet signing → `POST /api/actions/execute` → `tools/verifier` Check 5 `VERIFIED`.  
**Network:** Cardano **Preprod** testnet ONLY (never Mainnet, never real funds).  
**Decision Reference:** Proposed `D85` in [`docs/DECISIONS.md`](../DECISIONS.md) (supersedes D45/D71 rigidity for test verification and D72 unpinned fee limit).

---

## Prerequisites

1. **Funded Cardano Preprod wallet** (Lace browser extension on Network ID `0`, or an isolated operator-controlled test wallet with >= 15 tADA from the [Cardano Preprod Faucet](https://docs.cardano.org/cardano-testnets/tools/faucet/)).
2. **`BLOCKFROST_PROJECT_ID`** set in `.env` (Preprod key, never committed).
3. **`RECEIPT_SIGNING_PRIVATE_KEY`** set in `.env` matching published fingerprint `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`.
4. **PostgreSQL** running with all migrations applied (`pnpm migrate`).
5. **Owner wallet registered** via `tools/register-wallet.mjs` (never run `pnpm seed` on a registered DB).

---

## Step-by-Step Live Execution

1. **Create a Preprod escrow lock with a short test refund deadline (e.g., +5 minutes, requires D85 approval):**
   - Start API (`pnpm --filter @seyvixa/api start`) and Web (`pnpm --filter @seyvixa/web dev`).
   - Evaluate `ESCROW_LOCK`, sign approval in Lace, prepare unsigned lock tx via `POST /api/escrows`, sign in Lace (`partialSign: false`), and submit via `POST /api/actions/execute`.
   - Wait until the lock tx reaches >= 2 confirmations on Cardano Preprod.

2. **Wait for `refund_deadline` to elapse** (verify current Preprod slot time > `datum.refund_deadline`).

3. **Evaluate & Approve `ESCROW_REFUND`:**
   - Call `POST /api/actions/evaluate` with `action_type: "ESCROW_REFUND"` referencing the confirmed lock action.
   - Sign the canonical approval payload in Lace and submit to `POST /api/approvals` to obtain a single-use `svt_` execution ticket.

4. **Prepare, Inspect Fee Cap, Sign & Execute Refund:**
   - Call `POST /api/escrows/:lockActionId/refund` to obtain the unsigned Plutus V3 refund CBOR (sets `invalidBefore` strictly after `refund_deadline`).
   - Sign in Lace with `partialSign: true` (per D83).
   - Submit via `POST /api/actions/execute` — `inspectForTransition` verifies:
     - Exclusive settlement lock (no competing `ESCROW_RELEASE` or second `ESCROW_REFUND`)
     - Fee <= `MAX_ESCROW_TX_FEE_LOVELACE` (5,000,000 lovelace = 5 tADA)
     - Validity window within `MAX_TX_TTL_MS`

5. **Confirm, Record & Issue Refund Receipt:**
   - Poll / reconcile until `confirmations >= 2`.
   - `ensureSettlementReceipts` issues the Ed25519-signed `receipt.v0` with `chain.outcome = "refunded"` and `chain.refund_tx_id`.

6. **Independent Verification (Standalone CLI):**
   ```bash
   node tools/verifier/src/cli.ts \
     --receipt refund-receipt.json \
     --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba
   ```
   Confirm exit code `0` and Check 5 PASS verifying `invalidBeforeSlot > refundDeadlineMs`, buyer payout, and escrow UTxO spend.

7. **Record Evidence:**
   - Append redacted evidence (lock tx hash, refund tx hash, block height, confirmation depth, date, verifier CLI output, commit hash) to `docs/evidence/DV4-live-preprod-proof.md`. Never commit private keys, seeds, or bearer tokens.
