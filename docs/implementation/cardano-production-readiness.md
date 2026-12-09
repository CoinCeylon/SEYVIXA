# Cardano Integration & Mainnet Production Readiness Runbook (Phase 5)

> **Current Network:** **Cardano Preprod Testnet ONLY** (test ADA has zero monetary value; buyer-controlled prototype escrow). Do **not** deploy to Cardano Mainnet until every checklist item below is signed off.

## 1. Existing Verified Testnet Capabilities (Reused Intact)

- **Smart Contract:** Plutus V3 Aiken escrow validator (`contracts/cardano/validators/escrow.ak`, `DATUM_SPEC.md`).
- **Transaction Builders & Inspection:** `services/chain/src/{lock-tx,settlement-tx,inspect-submit-tx,reconcile-tx,tx-status}.ts` (`38/38` tests pass including live read-only Blockfrost Preprod status lookup).
- **Gateway Controls:** `apps/api/src/{escrow-prepare,chain-actions,escrow-lifecycle}.ts` — unsigned tx preparation, pre-submit tx inspection (`inspectForTransition`), duplicate escrow guard, startup reconciliation sweep (`reconcileOpenActions`), and CIP-30 Lace wallet integration (`apps/web/lib/wallet/`).

## 2. Mainnet Production Deployment Checklist (Mandatory Gate)

### A. Smart Contract Security (Blocking — from DV7 D42 Review)
- [ ] **Fix `Refund` full-amount / recipient restriction** in `escrow.ak` (`pays_recipient` currently checks `> 0` lovelace; enforce full locked amount minus bounded fee returned to `datum.buyer`).
- [ ] **Fix `Release` eUTxO double-satisfaction** in `escrow.ak` (bind `_own_ref` to supplier payout output or enforce a single escrow script input per tx).
- [ ] Complete an independent third-party Plutus V3 smart contract audit and freeze the audited script hash.

### B. Mainnet Configuration & Network Isolation
- [ ] Separate mainnet and preprod environments, databases, Blockfrost API keys, and `CARDANO_NETWORK=mainnet` guards.
- [ ] Enforce address-network prefix validation (`addr1` only on mainnet; reject `addr_test1` on mainnet and `addr1` on testnet).
- [ ] Set production `CONFIRMATION_DEPTH` appropriate for settlement finality (e.g., `>= 15` blocks on mainnet).

### C. Wallet Security & Signing Infrastructure
- [ ] **Zero plaintext private keys or seed phrases** in `.env`, CI, logs, or databases.
- [ ] Use hardware wallets (Ledger/Trezor via CIP-30) or HSM/KMS-backed signing for treasury/owner authorization.
- [ ] Maintain strict separation: AI agents NEVER hold signing keys or submit transactions.

### D. Transaction Monitoring, Compliance & Recovery
- [ ] Alerting on `UNKNOWN` / stuck transactions exceeding confirmation SLA, reconciliation errors, and Blockfrost rate limits.
- [ ] Idempotent retry runbook using persisted `external_ref` tx hashes (`reconcileOpenActions`).
- [ ] Legal, tax, and financial compliance review for Sri Lankan / cross-border commercial escrow before handling real monetary value.
