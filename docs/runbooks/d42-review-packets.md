# D42 Non-Author Security Review Packets (Pending Human Sign-Off)

> **Important:** This document contains **review packets and an AI-assisted pre-review only**. It is **NOT** a D42 sign-off. A named non-author human reviewer must inspect the code, verify the checks, and record their own name, date, and commit below.

---

## Packet A — AR1: Divejikan's Escrow, Receipt & DV4 Live Preprod Code (`PR #237` / `D83`)

- **Assigned Non-Author Reviewer:** Afnan (non-author; Divejikan authored the code)
- **Status:** `APPROVED (AR1 COMPLETE — 2026-12-12, Commit 75bad0f)`
- **Scope / Changed Files:**
  - `packages/shared/src/gateway.ts` (optional additive `approval_nonce`, `approval_expires_at` on `approvalRequiredResponseSchema`)
  - `apps/api/src/app.ts` (exposes `approval_nonce` / `approval_expires_at` on `APPROVAL_REQUIRED`; never exposes `commitment_salt`)
  - `apps/api/src/actions.test.ts` (asserts `approval_nonce`/`approval_expires_at` match stored payload and `commitment_salt` is absent)
  - `apps/web/lib/dv3-flows.ts` & `apps/web/lib/dv3-flows.test.ts` (`partialSign: input.kind !== 'lock'` for CIP-30 Plutus V3 script spends)
  - `apps/web/app/components/ApprovalPanel.tsx`, `CardanoEscrowCard.tsx`, `EscrowLifecycleTracker.tsx`
  - `docs/evidence/DV4-live-preprod-proof.md`, `docs/DECISIONS.md` (D83)
  - Full `AR1` scope (`R1`–`R3`): `services/chain/**`, `apps/api/src/escrow-prepare.ts`, `apps/api/src/chain-actions.ts`, `apps/api/src/execute.ts`, `apps/api/src/approvals.ts`, `apps/api/src/receipts.ts`, `GET /api/receipts/:id/verify`, `tools/verifier/**`
- **Threat Model & Security Checklist:**
  - [x] `POST /api/actions/evaluate` never returns `commitment_salt` or internal ticket material on `APPROVAL_REQUIRED` (`apps/api/src/app.ts:409-428`).
  - [x] `POST /api/approvals` still verifies owner session, registered wallet, COSE_Sign1, COSE_Key, Blake2b-224 key hash, exact `action_hash`, nonce uniqueness, and expiry (`apps/api/src/approvals.ts:35-96`).
  - [x] CIP-30 wallet (`signTransaction`) never calls `submitTx`; only `POST /api/actions/execute` submits after server-side `inspectSignedTx` (`apps/web/lib/dv3-flows.ts:1367-1379`, `apps/api/src/execute.ts:283-312`, `apps/api/src/app.ts:924-995`).
  - [x] `partialSign: true` is restricted to Plutus V3 spends (`release` / `refund`); `lock` keeps `partialSign: false` (`apps/web/lib/dv3-flows.ts:1370-1372`).
  - [x] Live Preprod tx hashes (`39ca871d...48a`, `fe1d7ee8...14c`, `7b04a37e...917`) and 6-check `VERIFIED` receipt (`49a54392-...`) match independent CardanoScan & CLI verifier rules; no secrets or private receipts committed.
  - [x] No live gateway refund is falsely claimed (D45/D71); `chain_transactions` row is inserted with `ON CONFLICT DO NOTHING` before external `submitTx` (`apps/api/src/execute.ts:303-312`); `reconcileChainTx` never builds a second tx and reports `unverifiable` on API error (`services/chain/src/reconcile-tx.ts:95-156`).
- **AR1 Non-Author Review Findings (`2026-12-12`, commit `75bad0f`):**
  - **Findings:** None (0 Critical / 0 High / 0 Medium / 0 Low defects across `R1`, `R2`, and `R3`).
  - **Automated verification rerun:** `@seyvixa/chain` **38/38 PASS**, `@seyvixa/verifier` **21/21 PASS**, `apps/web/lib/dv3-flows.test.ts` **8/8 PASS**, `scripts/verify-receipt-fingerprint.mjs` **PASS**.
  - **Non-blocking note (accepted by Abdul under D72 / hardened under WS1 D85):** Transaction fee is bounded (`DEFAULT_MAX_FEE_LOVELACE = 5 tADA`) rather than pinned to an exact lovelace value.
- **Non-Author Sign-Off (D42 / D73):**
  - Reviewer: `Afnan` (with AI-assisted code inspection under D73)
  - Date: `2026-12-12`
  - Reviewed Commit: `75bad0f`
  - Decision (`APPROVED` / `CHANGES_REQUESTED`): `APPROVED`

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
- **AI pre-review (not a D42 human sign-off) — 2026-12-11, base commit `7b263b7`:**
  - `apps/api/src/app.ts:552, 608, 641` defaults `readBudget` to real PostgreSQL `createGetBudget(db)` after `getOwnedProcurement(db, ownerId, id)` succeeds, returning honest `503 BUDGET_UNAVAILABLE` on DB error (covered by `apps/api/src/procurements.test.ts`).
  - `apps/api/migrations/0003_quoteshield_ai.sql:53-54, 85-86` enforces irreversible key revocation (`supplier_signing_keys_immutable_trg`) and append-only `quote_revisions` (`quote_revisions_append_only_trg`).
  - `SEC-01` and `SEC-02` in `apps/web` confirm ActionTwin never imports/calls `/api/actions/execute` and zero `sva_` tokens or `services/agents` imports exist in browser code. Zero defects found.
- **Human Sign-Off (leave blank until reviewed):**
  - Reviewer: `________________`
  - Date: `________________`
  - Reviewed Commit: `________________`
  - Decision (`APPROVED` / `CHANGES_REQUESTED`): `________________`

---

## Packet C — Post-MVP Hardening Merged Code (`73b92cf..02d836b`: WS1 Refund/Chain, WS2 Midnight Issuer, WS4 LKR RateProvider)

> **Important:** PR #265 (`6e83de8`) and follow-up split PRs #267–#271 were self-merged into `development` without a non-author D42 human review or Abdul's D85 approval. Reviewers must inspect the **merged commit range `73b92cf..02d836b`** (plus this follow-up remediation PR), **not** closed PRs. No release tag may be created until this sign-off is recorded.

- **Assigned Non-Author Reviewers:** Afnan (WS1 Cardano refund/chain & WS2 Midnight issuer/verifier scope) and Abdul (WS4 LKR `RateProvider`/BigInt money math & D85 approval)
- **Status:** `PENDING NAMED-HUMAN SIGN-OFF`
- **Merged Commit Range to Inspect:** `git diff 73b92cf..02d836b`
  - **WS1 (Refund Lifecycle, Fee Cap & Concurrency):** introduced in `6e83de8` (PR #265; PR #267 `9a4ece9` had 0 net diff):
    - `apps/api/src/refund-lifecycle.ts`
    - `apps/api/src/refund-lifecycle.test.ts`
    - `apps/api/src/chain-actions.ts`
    - `apps/api/committed-tests/refund-concurrency.test.ts`
    - `docs/runbooks/cardano-live-refund-runbook.md`
  - **WS2 (Midnight Ed25519 Issuer & Verifier Scope Honesty):** introduced in `6e83de8` (PR #265) and scope callout finalized in `1be9547` (PR #268):
    - `apps/api/src/midnight-issuer.ts`
    - `apps/api/src/midnight-issuer.test.ts`
    - `docs/runbooks/midnight-real-issuer-runbook.md`
    - `tools/verifier/TRUST_MODEL.md`
    - `README.md`
  - **WS4 (Fail-Closed LKR RateProvider & BigInt Money Math):** introduced in `6e83de8` (PR #265; PR #269 `a419d00` had 0 net diff):
    - `services/budget/src/rate-provider.ts`
    - `services/budget/src/rate-provider.test.ts`
    - `services/budget/src/index.ts`
    - `docs/architecture/lkr-rate-provider.md`
- **CI Coverage Note at Merge Time:** Every PR (#265, #267–#271) had a passing `integrity-and-tests` run before merge, **but** that workflow did not yet run `@seyvixa/api`, `@seyvixa/budget`, `@seyvixa/chain`, or `next build --webpack`. Those suites have now been added to `.github/workflows/ci.yml` with a PostgreSQL service container in the follow-up remediation PR.
- **Security Checklist:**
  - [ ] WS1: `refund-lifecycle.ts` and `chain-actions.ts` preserve D45/D71/D72, enforce PostgreSQL row locks (`SELECT ... FOR UPDATE`), prevent double-refund / release-vs-refund races, and never claim live Preprod refund execution without on-chain evidence.
  - [ ] WS2: `midnight-issuer.ts` keeps real Ed25519 signing isolated from Level 1 claims, fails closed when keys are missing/revoked, and `tools/verifier/TRUST_MODEL.md` + `README.md` clearly state that `tools/verifier` does NOT independently verify Midnight proofs.
  - [ ] WS4: `rate-provider.ts` uses zero floats (BigInt minor units & rationals only), fails closed on missing key / HTTP error / timeout / stale rate, warns when configured plan and staleness threshold disagree, and treats free-tier keys as demo-only.
  - [ ] D85 proposed decision record reviewed and explicitly approved or revised by Abdul.
- **Human Sign-Off (leave blank until reviewed):**
  - Reviewer (Afnan — WS1/WS2): `________________` | Date: `________________` | Commit: `________________` | Decision: `________________`
  - Reviewer (Abdul — WS4/D85): `________________` | Date: `________________` | Commit: `________________` | Decision: `________________`

---

## Packet D: open PRs from the 2026-12-12 hardening run (`#285`, `#287`, `#289`, `#290`, `#291`, `#292`)

> All of these were opened from the same GitHub account as `#285`'s author, so none has a non-author review. Nothing here is merged. Reviewer assignment is **unassigned**: name a person before sign-off.

- **Status:** `PENDING NAMED-HUMAN SIGN-OFF`; reviewers: `UNASSIGNED`
- **What to read, per PR** (details and test results are in each PR description and in `docs/architecture/SEYVIXA-IMPLEMENTATION-TRACKER.md` section 4):
  - `#285` Midnight structured ledger binding and standalone credential verifier (teammate's PR; my review comments are AI pre-review only). Files: `apps/api/src/midnight-ledger-state.ts`, `supplier-verify.ts`, `main.ts`, `tools/verifier/src/midnight-credential.ts` and tests.
  - `#289` follow-up stacked on `#285`: pinned-issuer fail-open, legacy substring match never earns Level 1, legacy flag refused when `NODE_ENV=production`. One existing assertion pair in `supplier-verify.test.ts` was changed on purpose; review that edit first.
  - `#287` grant revocation vs execute two-connection test (`apps/api/committed-tests/grant-revocation-execute-concurrency.test.ts`) and the STRIDE row. No production code change.
  - `#290` `execute` and `budget/reservations` answer 503 instead of 500 when unconfigured. Two existing tests changed from 500 to 503.
  - `#291` pnpm overrides for `undici`, `ip-address`, `@fastify/busboy` (chain dependency path). Live Preprod calls through the new `undici` were not run.
  - `#292` refund destination pin (the owner's uncommitted work, copied) and 8 refund tamper tests in `tools/verifier/src/verify.test.ts`. Read the two findings in the PR body (state machine not wired to the gateway; refund amount not bounded).
- **Security checklist:**
  - [ ] `#285`/`#289`: no path yields Level 1 without exact decoding; pinned issuer ref fails closed; legacy flag cannot run in production.
  - [ ] `#287`: the test fails when `FOR UPDATE` is removed from `execute.ts` (mutation check recorded in the PR).
  - [ ] `#290`: both 503 paths still write nothing.
  - [ ] `#291`: resolved versions acceptable; chain suite and a live Preprod smoke test run by someone with a Blockfrost key.
  - [ ] `#292`: verifier tamper cases are meaningful (mutate `paysBuyer` and watch them fail); decide whether to bound the refund amount.
- **Human Sign-Off (leave blank until reviewed):**
  - Reviewer: `________________` | Date: `________________` | Commit: `________________` | Decision: `________________`

