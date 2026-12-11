# D42 Non-Author Security Review Packets (Pending Human Sign-Off)

> **Important:** This document contains **review packets and an AI-assisted pre-review only**. It is **NOT** a D42 sign-off. A named non-author human reviewer must inspect the code, verify the checks, and record their own name, date, and commit below.

---

## Packet A — AR1: Divejikan's Escrow, Receipt & DV4 Live Preprod Code (`PR #237` / `D83`)

- **Assigned Non-Author Reviewer:** Afnan (or teammate other than Divejikan)
- **Status:** `PENDING NAMED-HUMAN SIGN-OFF`
- **Scope / Changed Files:**
  - `packages/shared/src/gateway.ts` (optional additive `approval_nonce`, `approval_expires_at` on `approvalRequiredResponseSchema`)
  - `apps/api/src/app.ts` (exposes `approval_nonce` / `approval_expires_at` on `APPROVAL_REQUIRED`; never exposes `commitment_salt`)
  - `apps/api/src/actions.test.ts` (asserts `approval_nonce`/`approval_expires_at` match stored payload and `commitment_salt` is absent)
  - `apps/web/lib/dv3-flows.ts` & `apps/web/lib/dv3-flows.test.ts` (`partialSign: input.kind !== 'lock'` for CIP-30 Plutus V3 script spends)
  - `apps/web/app/components/ApprovalPanel.tsx`, `CardanoEscrowCard.tsx`, `EscrowLifecycleTracker.tsx`
  - `docs/evidence/DV4-live-preprod-proof.md`, `docs/DECISIONS.md` (D83)
- **Threat Model & Security Checklist:**
  - [ ] `POST /api/actions/evaluate` never returns `commitment_salt` or internal ticket material on `APPROVAL_REQUIRED`.
  - [ ] `POST /api/approvals` still verifies owner session, registered wallet, COSE_Sign1, COSE_Key, Blake2b-224 key hash, exact `action_hash`, nonce uniqueness, and expiry.
  - [ ] CIP-30 wallet (`signTransaction`) never calls `submitTx`; only `POST /api/actions/execute` submits after server-side `inspectSignedTx`.
  - [ ] `partialSign: true` is restricted to Plutus V3 spends (`release` / `refund`); `lock` keeps `partialSign: false`.
  - [ ] Live Preprod tx hashes (`39ca871d...48a`, `fe1d7ee8...14c`, `7b04a37e...917`) and 6-check `VERIFIED` receipt (`49a54392-...`) match independent CardanoScan & CLI verifier rules; no secrets or private receipts committed.
  - [ ] No live gateway refund is falsely claimed (D45/D71).
- **AI-Assisted Pre-Review (NOT a D42 sign-off):** Checked diff of commits `345974e` and `02dca41`; all 452 API tests, 38 chain tests, 21 verifier tests, and 157 web tests pass; zero `commitment_salt` leakage; zero changes to `contracts/cardano` or `tools/verifier`.
- **Human Sign-Off (leave blank until reviewed):**
  - Reviewer: `________________`
  - Date: `________________`
  - Reviewed Commit: `________________`
  - Decision (`APPROVED` / `CHANGES_REQUESTED`): `________________`

---

## Packet B — UI Redesign (`#142`–`#149`), QuoteShield (`AQT4`–`AQT6`) & DV5 Task A

- **Assigned Non-Author Reviewer:** Abdul (or non-author teammate)
- **Status:** `PENDING NAMED-HUMAN SIGN-OFF`
- **Scope / Changed Files:**
  - `apps/api/src/owner-scope.ts`, `packages/shared/src/procurement-api.ts` (DV5 Task A additive summary fields: `actions`, `settlements`, `receipt_id`; now paired with real `getBudget` in Class A1)
  - `apps/api/migrations/0003_quoteshield_ai.sql`, `apps/api/src/quote-shield.ts`, `tools/enroll-supplier-key.mjs` (QuoteShield Ed25519 signing, append-only revisions, irreversible revocation trigger)
  - `apps/web/app/**` (`#142`–`#149` display-only UI redesign)
- **Threat Model & Security Checklist:**
  - [ ] `GET /api/procurements/:id` never leaks `canonical_payload`, `commitment_salt`, `ticket_nonce`, or another owner's rows (`actions`, `settlements`, `receipt_id`, `budget` all owner-scoped).
  - [ ] QuoteShield DB triggers enforce append-only `quote_revisions` and irreversible `REVOKED` key status; enrolled suppliers cannot be downgraded to unsigned quotes.
  - [ ] `receipt.v0` and `tools/verifier` remain untouched; QuoteShield evidence is returned separately.
  - [ ] UI renders supplier text as escaped plain text (zero `dangerouslySetInnerHTML`), never embeds `sva_` tokens, and never imports `services/agents`.
  - [ ] ActionTwin AI never imports or calls `/api/actions/execute` (`SEC-01` test passes).
- **AI-Assisted Pre-Review (NOT a D42 sign-off):** Static and automated test checks (`SEC-01`, `SEC-02`, `QS-01..QS-20`, `procurements.test.ts` cross-owner 404 tests) all pass. No automated defects found.
- **Human Sign-Off (leave blank until reviewed):**
  - Reviewer: `________________`
  - Date: `________________`
  - Reviewed Commit: `________________`
  - Decision (`APPROVED` / `CHANGES_REQUESTED`): `________________`
