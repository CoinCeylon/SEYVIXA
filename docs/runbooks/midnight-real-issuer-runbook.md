# Midnight Real Credential Issuer Runbook (Workstream 2)

**Status:** `BLOCKED — needs Midnight Preview credentials & proof server` (`MIDNIGHT_ISSUER_PRIVATE_KEY`, `MIDNIGHT_INDEXER_URL`, `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS`, and `MIDNIGHT_PROOF_SERVER_URL` are unset in this environment).  
**UI Honesty Rule:** Until a live Preview proof is verified end-to-end with this issuer, the UI and docs remain at **Level 2 — Simulated** (or record the 11 Dec Afnan simulated-issuer Preview tx `fe55976b...4e57` explicitly as simulated issuer).

---

## Privacy Boundary (Public vs. Private)

| Data Element | Where Stored | On-Chain / Public? | Logged? |
|---|---|---|---|
| Supplier tax ID, NIC, bank account, KYB PDFs | Off-chain issuer vault only | **NEVER** | **NEVER** |
| Attribute commitment salt (32-byte random) | Off-chain issuer / supplier wallet | **NEVER** | **NEVER** |
| Issuer Ed25519 private key (`MIDNIGHT_ISSUER_PRIVATE_KEY`) | Server env / KMS / HSM only | **NEVER** | **NEVER** |
| `attribute_commitment` (salted SHA-256) | Signed credential envelope | Public hash only (zero PII) | Hash only |
| `credential_id`, `subject_id` (UUID), `issuer_id`, `expires_at`, `challenge_nonce` | Signed credential + Preview contract public ledger | Public (non-PII UUIDs & nonce) | Yes |

---

## Key Custody & Setup

1. Generate an isolated Ed25519 issuer keypair **outside the git repo**:
   ```bash
   node -e 'import("node:crypto").then(({generateKeyPairSync,createHash})=>{const {privateKey,publicKey}=generateKeyPairSync("ed25519");console.log("PUBLIC_FINGERPRINT="+createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex"));console.log("PRIVATE_DER_B64URL_LENGTH="+privateKey.export({type:"pkcs8",format:"der"}).toString("base64url").length);})'
   ```
2. Store the PKCS#8 DER base64url private key in your host secret manager and inject as `MIDNIGHT_ISSUER_PRIVATE_KEY` in the API server environment only. Never commit to `.env.example`, Git, or `apps/web`.
3. Configure:
   - `MIDNIGHT_INDEXER_URL` (Midnight Preview GraphQL indexer)
   - `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` (deployed `supplier_eligibility.compact` address)
   - `MIDNIGHT_PROOF_SERVER_URL` (`midnightntwrk/proof-server:9.0.2`)
4. Execute `POST /api/suppliers/:id/verify` (challenge → issuer signs credential bound to `challenge_nonce` → Midnight proof server submits ZK tx → gateway verifies both issuer signature/revocation and Preview indexer state).
5. Record redacted evidence (contract address, tx hash, block height, challenge nonce, date, commit hash) in `docs/evidence/T5.4-midnight-eligibility.md`.
