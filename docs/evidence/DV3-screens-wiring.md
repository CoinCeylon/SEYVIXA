# DV3 — Screen 2 Approval Panel & Screen 3 Wiring Evidence (`T9.2b`, `T9.3`)

- **Branch:** `feat/divejikan/DV3-screens-wiring`
- **Owner:** Divejikan
- **Scope:** `T9.2b` (Screen 2 approval panel) and `T9.3` (Screen 3 Midnight status, Escrow A + Escrow B refund evidence, interactive escrow prepare/sign/execute flow, live receipt verify + P0-7 tamper button)

---

## 1. Automated Verification Summary

| Check | Command | Result |
|---|---|---|
| Unit & component flow tests (`apps/web`) | `node --test "mocks/*.test.ts" "lib/*.test.ts" "lib/wallet/*.test.ts" "app/components/*.test.ts" "app/workspace/*.test.ts" "app/trust/*.test.ts" "app/settlement/*.test.ts"` | **93 / 93 passed** (25 suites, 0 failures) |
| TypeScript strict check (`apps/web`) | `tsc --noEmit -p .` | **0 errors** (`exit 0`) |
| Next.js 16.4.6 production build (SSR + client webpack bundle) | `node node_modules/next/dist/bin/next build --webpack` | **Succeeded** (`exit 0`; `/`, `/workspace`, `/trust`, `/settlement` prerendered cleanly with zero `node:crypto` / `node:util` client-bundle errors) |

### Key DV3 Test Cases (`apps/web/lib/dv3-flows.test.ts`)
1. **Browser-safe RFC 8785 Canonical JSON & SHA-256 Parity:** Proves `canonicalizeBrowserJson` and `computeBrowserActionHashHex` (WebCrypto `crypto.subtle.digest('SHA-256', ...)`) match `@seyvixa/shared`'s `canonicalize` and `actionHash` byte-for-byte on `mocks/action.json`.
2. **Exact CIP-30 `signData` Message Rules (Blueprint §6.5):** Proves `buildCanonicalApprovalMessage` produces exact server-compatible canonical JSON (`{"action_hash":...,"domain":"seyvixa-approval-v1","expires_at":...,"nonce":...}`) and rejects bare or malformed hashes.
3. **T9.2b Approval Signing & Strict Request Body:** Proves `runApprovalSigningFlow` calls `connectWallet` -> `getAddress` -> `signMessage` and posts strictly `{ action_id, signature, key }` to `POST /api/approvals` (never sending `owner_id`, `action_hash`, `nonce`, or `expiry`).
4. **T9.2b Real Error Code Propagation & All 5 Panel States:** Proves `deriveApprovalPanelViewModel` and `runApprovalSigningFlow` cover all 5 states (`loading`, `ready`, `signing`, `rejected`, `approved`) and surface real server/wallet error codes (`WALLET_NOT_REGISTERED`, `SIGNING_REJECTED`, `SIGNATURE_INVALID`, `MISSING_ACTION_ID`).
5. **T9.3 Escrow Prepare -> Wallet `signTransaction` (Never Submits) -> CIP-30 Witness-Set Assembly -> `POST /api/actions/execute`:** Traps `wallet.api.submitTx` to prove the wallet never submits transactions, verifies `assembleSignedTransactionCbor` merges the CIP-30 `transaction_witness_set` map into the 4-element Cardano Transaction CBOR without altering `transaction_body` bytes or stripping Plutus V3 scripts/redeemers, verifies `POST /api/escrows` -> `signTransaction` -> `POST /api/actions/execute` with `ticket` on `ESCROW_LOCK`, omits `ticket` on `ESCROW_RELEASE` (D17), and surfaces `TX_MISMATCH` on `403`.
6. **T9.3 Live Receipt Verification (`GET /api/receipts/:id/verify`):** Verifies handling of `VERIFIED`, `UNVERIFIABLE`, and `404` responses alongside the interactive P0-7 client tamper demo.
7. **Blueprint §13 & §16 Source Audit:** Asserts required persistent labels, fallback badges, mock fixture badges, published receipt key path (`keys/receipt-signing-public.json`, fingerprint prefix `3a21702b80f00a29`), and zero LKR-to-ADA conversion claims across Screen 2 and Screen 3 components.

---

## 2. Pre-existing Issues Fixed During DV3

1. **Fake FNV-1a hash & `setTimeout` mock approval in `ApprovalPanel.tsx`:** Replaced Shahnas's placeholder 32-bit FNV hash (`computeActionHash` labelled `"Blake2b / SHA-256"`) and `setTimeout` mock `ed25519_sig_...` with genuine WebCrypto SHA-256 over RFC 8785 canonical JSON, CIP-30 `signMessage`, and `POST /api/approvals`.
2. **Unmarked mock data labelled `"CARDANO PREPROD LIVE"` in `CardanoEscrowCard.tsx`:** Added explicit `MOCK SETTLEMENT FIXTURE` badge when displaying fallback fixture data, disambiguated CardanoScan `aria-label`s, and added interactive Lock / Release / Refund prepare -> `signTransaction` -> `POST /api/actions/execute` controls.
3. **Wrong receipt key path & Check 6 over-claim in `ReceiptCard.tsx`:** Replaced non-existent `keys/receipt-signer.pub.pem` with the real published key path `keys/receipt-signing-public.json` (`3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`), corrected Check 6 text to `"Midnight reference (attested by SEYVIXA signature; simulated issuer)"` (Blueprint §6.8 / §13 / §16), and wired live `GET /api/receipts/:id/verify`.

---

## 3. Manual UI & Honesty Checklist

- [x] `"Simulated LKR budget — not real money"` visible persistently in header (`PersistentLabels`) and Screen 2 `ApprovalPanel`.
- [x] `"Cardano testnet — test ADA has no monetary value"` visible persistently in header (`PersistentLabels`), Screen 2 `ApprovalPanel`, and Screen 3 `CardanoEscrowCard`.
- [x] Real fallback level badges rendered via `FallbackBadge` (`"Cardano testnet — buyer-controlled prototype escrow"` Level 1 and `"Midnight testnet — proof verified (simulated issuer)"` Level 2).
- [x] `"buyer-controlled prototype"` explicitly stated on both Screen 2 and Screen 3 escrow cards.
- [x] Mocked values explicitly marked (`MOCK ACTION FIXTURE`, `MOCK SETTLEMENT FIXTURE`, `MOCK RECEIPT FIXTURE`).
- [x] Zero LKR-to-ADA conversion rates, formulas, or `"ADA pays supplier"` claims anywhere in UI or tests.
- [x] No wallet registration screen built (Option A: UI shows connected Preprod address or one-time setup script note).
- [x] All 5 `ApprovalPanel` states (`loading`, `ready`, `signing`, `rejected`, `approved`) render cleanly with no blank or broken states; form controls have explicit `<label htmlFor>` bindings, `type="button"` on non-submit buttons, `aria-hidden="true"` on decorative SVGs, and `role="alert"` / `role="status"` live regions.

---

## 4. Honest Report: What Could Not Be Tested Live & API Gap for Abdul

### A. Live Browser CIP-30 Extension Interaction
- Automated CLI / headless runs cannot click a live Lace or Eternl browser extension popup (`window.cardano.lace` / `window.cardano.eternl`), and local PostgreSQL (`localhost:5432`, Docker Desktop stopped) + `main.ts` chain start-up wiring (bundle BB) are not running in this CLI session.
- CIP-30 wallet integration is verified against the real `apps/web/lib/wallet` implementation and typed `fetch` contracts in unit/integration tests; end-to-end interactive clicking in Chrome with Lace on Preprod requires starting PostgreSQL + `apps/api` (after BB startup wiring) + `apps/web`.

### B. API Read-Model Gap Reported to Abdul (Per DV3 Card: "Do not add a route. Report the gap to Abdul.")
- Currently, `GET /api/procurements/:id` (`packages/shared/src/procurement.ts` / `apps/api/src/procurements.ts`) returns `{ procurement, quotes, permissions, decision_log, budget }`, **without**:
  1. Stored `actions` records (`action_id`, canonical `payload`, `action_hash`, `status`) for Screen 2 (`ApprovalPanel`) when revisiting `/trust` directly without evaluating in the same browser tab.
  2. Stored `escrows` / `chain_transactions` records (`escrow_id`, `lock_tx_hash`, `release_tx_hash`, `refund_tx_hash`, `status`) for Screen 3 (`CardanoEscrowCard`).
  3. Stored `receipts` (`receipt_id` / `verification` view) for Screen 3 (`ReceiptCard`).
- Per DV3 rules, **zero** new routes or shared schema fields were invented: Screen 2 lets the owner evaluate `ESCROW_LOCK` live from a quote via `POST /api/actions/evaluate` (passing `action_id` + `ticket` to Screen 3 via `sessionStorage`) or enter an evaluated `action_id`, and Screen 3 lets the owner enter `action_id` / `escrow_id` / `receipt_id` for live API calls while keeping `settlement.json` clearly badged as `MOCK ... FIXTURE`.
