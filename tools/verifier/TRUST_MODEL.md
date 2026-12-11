# SEYVIXA Standalone Receipt Verifier — Trust Model & Auditor Quickstart (Workstream 3)

> **What This Verifier Does NOT Verify (Read First):**
> - **Midnight zero-knowledge proofs are NOT independently verified.** Check 6 rests on SEYVIXA's Ed25519 signature over the receipt; independent Midnight Preview proof/contract verification is not implemented in this CLI, and the demo issuer is simulated.
> - **Fiat LKR settlement & off-chain physical delivery are NOT verified.** Cardano Preprod holds test ADA (`tADA`) with zero monetary value; the verifier does not check bank transfers or physical goods delivery.
> - **Signer identity outside the pinned fingerprint is NOT verified.** The auditor must obtain `--trusted-fingerprint` from an independent channel outside the receipt file.

## Under-5-Command Auditor Quickstart

Anyone (judge, auditor, or supplier) can independently verify a SEYVIXA `receipt.v0` JSON file **with zero access to SEYVIXA's API server or PostgreSQL database**:

```bash
# 1. Clone and install pinned dependencies
git clone https://github.com/CoinCeylon/SEYVIXA.git && cd SEYVIXA
pnpm install --frozen-lockfile

# 2. Verify the published signing key fingerprint matches an independent external source
node scripts/verify-receipt-fingerprint.mjs

# 3. Verify a receipt against Cardano Preprod (human-readable output)
BLOCKFROST_PROJECT_ID="<your-preprod-key>" node tools/verifier/src/cli.ts \
  --receipt <path/to/receipt.json> \
  --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba

# 4. Deterministic JSON mode for CI / automated audits (exit codes: 0=VERIFIED, 1=REJECTED, 2=UNVERIFIABLE)
BLOCKFROST_PROJECT_ID="<your-preprod-key>" node tools/verifier/src/cli.ts \
  --receipt <path/to/receipt.json> \
  --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba --json
```

---

## Trust Model

### What the Standalone Verifier Trusts
1. **The caller-supplied `--trusted-fingerprint`** (64 lowercase hex SHA-256 of the Ed25519 SPKI public key, verified against `keys/receipt-signing-public.json`).
2. **Cardano Preprod public blockchain state** (via Blockfrost Preprod API) for Lock UTxO inline datum, salted `action_commitment`, and Release/Refund spend + required signers + refund `invalidBeforeSlot > refund_deadline`.
3. **Standard cryptographic primitives:** Node.js Ed25519 (`node:crypto`), RFC 8785 canonical JSON, SHA-256, and pinned `@meshsdk/core@1.9.1` CIP-30 `COSE_Sign1` verification.

### What the Standalone Verifier Does NOT Trust
1. **SEYVIXA's API server or PostgreSQL database** — never contacted.
2. **Any public key embedded inside a receipt** — rejected if present; `--public-key` CLI flag is intentionally forbidden.
3. **Unconfirmed or shallow transactions** — reported as `UNVERIFIABLE` (exit code `2`), never `VERIFIED`.
4. **Midnight simulated issuer claims** — Check 6 always prints the honest disclosure (`Midnight verification rests on SEYVIXA's signature...`) unless independent Midnight network proof verification is implemented and confirmed.

## Deterministic Exit Codes
- `0` — `VERIFIED` (all applicable checks passed)
- `1` — `REJECTED` (invalid arguments, malformed/truncated JSON, tampered signature, mismatched datum/hash, missing on-chain tx, or wrong payee/signer)
- `2` — `UNVERIFIABLE` (indexer unreachable, insufficient confirmation depth, or unexpected runtime error)
