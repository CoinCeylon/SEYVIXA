# DV2 Evidence — Receipt Generator (T8.1), Verify Endpoint (T8.6), and P0-7 / Schema Compatibility

**Prototype boundary:** Buyer-controlled prototype escrow on Cardano Preprod testnet (test ADA has no monetary value). Simulated LKR budget (not real money). Midnight supplier eligibility is at spike/simulated-issuer level (`Midnight toolchain demo (example contract). Supplier eligibility is simulated.`).

## 1. What Was Built and Verified Offline

### T8.1 — `generateReceipt(db, ownerId, procurementId, view, deps)` (`apps/api/src/receipts.ts`, `owner-scope.ts`)
- Reads owner-scoped procurement, registered wallet, succeeded `ESCROW_LOCK` action, CIP-30 approval, `chain_transactions` (`escrow_utxo_ref`, `lock_tx_id`), optional succeeded settlement (`release_tx_id` or `refund_tx_id`), `policy_events`, and optional Midnight challenge via `owner-scope.ts` (decision D27).
- Signs the exact RFC 8785 canonical JSON payload with the server's Ed25519 receipt private key (`RECEIPT_SIGNING_PRIVATE_KEY` from `.env`, D40), sets `kid` only (never embeds a public key), validates against `schemas/receipt.v0.schema.json`, and persists into `receipts`.
- `verification` view omits `approved_action` (Group 6 business details) and omits `decisions` / `resource` / `agent` names from `policy_summary` (Group 5).

### T8.6 — `GET /api/receipts/:id/verify` (`apps/api/src/app.ts`, `apps/api/src/receipts.ts`)
- Owner-scoped (`sessionOwner` + join `receipts` -> `procurements` on `owner_id`, D27: unknown or another owner's receipt returns `404 NOT_FOUND`).
- Wraps `verifyReceipt` (`@seyvixa/verifier/verify`) using the server's configured `trustedFingerprint`.
- Returns `VERIFIED`, `REJECTED`, or `UNVERIFIABLE` (never marks `VERIFIED` when chain data is unavailable) and includes an explicit note that independent verification uses the standalone CLI (`tools/verifier`).

### Commands Run & Observed Results

```bash
# 1. DV2 generator, P0-7 tamper, privacy stripping, outcomes (locked/released/refunded), fail-closed & verify route tests
cd apps/api && node --test "src/receipts.test.ts"
# -> 4/4 passed (full & verification views pass all 6 verifier checks; locked & refunded outcomes pass; P0-7 field tampering, embedded key, unknown kid, and DB row metadata mismatch -> REJECTED; query-param override -> 400; route 401/404/VERIFIED/UNVERIFIABLE/configured-fingerprint -> pass)

# 2. TypeScript strict check
tsc --noEmit -p apps/api
# -> 0 errors

# 3. Schema v0 specification check (T8.5)
node --test "schemas/receipt.v0.schema.test.mjs"
# -> 5/5 passed

# 4. Tamper script CLI check (T8.4 / P0-7)
cd tools/verifier && node --test "tamper/tamper.test.ts"
# -> 3/3 passed
```

### Scratch Mutation Table (`apps/api/src/receipts.ts` & `app.ts`)

| # | Mutated Check | Result |
|---|---|---|
| M1 | Include `approved_action` in `verification` view (privacy leak) | **KILLED** |
| M2 | Disable `approval.nonce === approvedAction.nonce` check | **KILLED** |
| M3 | Disable `Blake2b-224(payment_pubkey) === payment_key_hash` check | **KILLED** |
| M4 | Disable settlement `chain_transactions` match check | **KILLED** |
| M5 | Allow `null` `commitment_salt` | *Caught by defense-in-depth (`!HEX_32_BYTES_RE.test`)* |
| M6 | Disable stored row metadata (`key_id`/`view`/`procurement_id`) vs signed payload check | **KILLED** |
| M7 | Allow arbitrary query params on `GET /api/receipts/:id/verify` | **KILLED** |
| M8 | Skip `sessionOwner` auth check on `GET /api/receipts/:id/verify` | **KILLED** |

## 2. What Was NOT Yet Run (Live Preprod E2E Receipt — Pending Dependencies)

Per `DV2-receipts-end-to-end.md` ("Depends on: DV1 (a real lock and release with the salt saved), and Abdul's BA (execute writes `chain_transactions` and `actions.external_ref`)"):
- A live Preprod `VERIFIED` receipt file and its tampered `REJECTED` counterpart generated from a real database + real Preprod salt-saved lock/release run have **not** been produced yet because:
  1. Abdul's BA bundle (`T1.3b` real executors writing `chain_transactions` and `actions.external_ref`) is not yet merged on `development`.
  2. The DV1 live Preprod salt-saved lock + release run has not yet been executed with the Preprod test wallet.
- No simulated receipt has been labelled or saved as a real Preprod receipt. Once BA and the DV1 live Preprod run complete, `generateReceipt` + `pnpm --filter @seyvixa/verifier verify -- <receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba` will produce and record the real `VERIFIED` and tampered `REJECTED` artefacts here.
