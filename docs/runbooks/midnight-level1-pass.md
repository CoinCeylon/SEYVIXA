# Runbook — Midnight Level 1 Fresh End-to-End Pass (T5.4-R)

- **Owner:** Afnan
- **Current status:** `PREPARED-AWAITING-HUMAN` (local gateway currently reports **Level 2 — Simulated** because `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` is not configured and no fresh HTTP-bound Level 1 pass has been committed).
- **Honesty rule:** Do **not** change any UI label or doc to "Level 1" until Step 5 below succeeds and its real evidence is committed. The UI derives its level strictly from the backend verification record.

## Pre-Flight Audit (Verified in Code)

`apps/api/src/supplier-verify.ts` is fail-closed (verified by `apps/api/src/midnight-preview.test.ts`):
- Missing `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` or `MIDNIGHT_INDEXER_URL` → returns **Level 2 — Simulated** (never Level 1).
- Replayed, expired, or mismatched challenge nonce → rejected.
- Contract address mismatch or indexer unavailable → fails closed (never Level 1).

## Ordered Execution Steps (Afnan)

1. **Confirm Midnight Preview contract deployment & env vars on the demo host:**
   - Set in server `.env` (never commit):
     - `MIDNIGHT_INDEXER_URL=https://indexer.preview.midnight.network/api/v1/graphql`
     - `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS=0845581b9ea04ebc86594245ce5e4003c87527bda9cb169ecd62ce8a98ea3317`
   - Restart Gateway API (`pnpm --filter @seyvixa/api start`).

2. **Issue a fresh single-use challenge from the Gateway API:**
   ```bash
   # Authenticated as owner session against http://127.0.0.1:4000
   curl -s -b cookies.txt -X POST \
     http://127.0.0.1:4000/api/suppliers/50000000-0000-4000-8000-00000000000a/verify \
     -H "Content-Type: application/json" \
     -d '{"procurement_id":"40000000-0000-4000-8000-000000000001"}'
   ```
   Record the returned `challenge_id` and `nonce`.

3. **Generate and submit the Midnight Preview ZK eligibility proof bound to that exact `<nonce>`:**
   ```bash
   node contracts/midnight/eligibility/deploy-preview.mjs verify <nonce>
   ```
   Record the Preview transaction hash (`tx_hash`) and block/timestamp.

4. **Submit the proof reference back to the Gateway API:**
   ```bash
   curl -s -b cookies.txt -X POST \
     http://127.0.0.1:4000/api/suppliers/50000000-0000-4000-8000-00000000000a/verify \
     -H "Content-Type: application/json" \
     -d '{"procurement_id":"40000000-0000-4000-8000-000000000001","challenge_id":"<challenge_id>","tx_hash":"<preview_tx_hash>"}'
   ```
   **Expected response:** `verification_level: "LEVEL_1"`, `status: "VERIFIED"`, matching contract address and `tx_hash`.

5. **Capture and commit genuine evidence:**
   - Append the challenge ID, nonce, Preview `tx_hash`, contract address, UTC timestamp, and redacted HTTP response to `docs/evidence/T5.4-midnight-eligibility.md`.
   - Update only the Midnight row in `docs/STATUS.md` and open a PR for review.
   - Note: `tools/verifier` Check 6 still keeps its honest note that the issuer is simulated.
