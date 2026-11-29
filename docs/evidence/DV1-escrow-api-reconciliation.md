# DV1 Evidence — Escrow Prepare Endpoints (T7.6), Chain Reconciliation (T7.7), and Live Preprod Proof Status

**Prototype boundary:** Buyer-controlled prototype escrow on Cardano Preprod testnet (test ADA has no monetary value).

## 1. What Was Run and Verified (Deterministic Unit & Typecheck Evidence)

### T7.7 — Chain Reconciliation (`services/chain/src/reconcile-tx.ts`)
- Implemented `reconcileChainTx(input, deps)` for P0-6 interrupted execution recovery without ever building a second transaction.
- Verified with `node --test "src/*.test.ts"` in `services/chain`: **37/37 unit tests passed** (1 live Preprod `tx-status` test skipped without env; 6/6 new `reconcile-tx.test.ts` tests passed covering `confirmed`, `pending_on_chain`, `resubmit_safe` with identical hash check + mismatched-tx refusal, `failed` on expired validity window or `contract_validation_failed`, and `unverifiable` when the chain-data API is down or throws).
- `tsc --noEmit -p .` in `services/chain`: **0 errors**.

### T7.6 — Escrow Prepare Endpoints (`apps/api/src/escrow-prepare.ts`, `apps/api/src/app.ts`)
- Implemented the three Blueprint Section 7 prepare routes:
  - `POST /api/escrows` (`ESCROW_LOCK`)
  - `POST /api/escrows/:id/release` (`ESCROW_RELEASE`)
  - `POST /api/escrows/:id/refund` (`ESCROW_REFUND`)
- Owner comes strictly from the server-side session (`sessionOwner`). Body is strict (`{ action_id }` only). Never submits transactions. Refuses release/refund until the corresponding `ESCROW_LOCK` action has `status = 'SUCCEEDED'`.
- Verified with `node --test "src/escrow-prepare.test.ts"` in `apps/api`: **2/2 suites passed** (identical unsigned lock tx for same stored action, strict body rejection of extra fields -> 400, unauthenticated -> 401, another owner's `action_id` -> 404, pending/wrong-type -> 409, release/refund before lock `SUCCEEDED` -> 409, refund before deadline -> 409, release and post-deadline refund after lock `SUCCEEDED` -> 200 unsigned CBOR).
- `tsc --noEmit -p .` in `apps/api`: **0 errors**.

## 2. What Was NOT Yet Run (Live Preprod Proof — Pending Manual Wallet Run)

The live Cardano Preprod proof items in DV1 have **not** been executed yet and must be run manually with the Preprod test wallet (never committing or logging seed phrases, private keys, or Blockfrost keys):

1. **Escrow 1 (Salt-saved Lock + Release):**
   - Lock on Preprod with a newly generated commitment salt saved (never reusing the lost salt from the prior run), then release.
   - Pending: Lock tx ID + Cardanoscan link, Release tx ID + Cardanoscan link, and verifier Check 4 pass confirmation.
2. **Escrow 2 (Short-deadline Lock + Refund):**
   - Lock on Preprod with a short `refund_deadline`, wait until strictly after the deadline, then refund.
   - Pending: Lock tx ID + Cardanoscan link, Refund tx ID + Cardanoscan link.
