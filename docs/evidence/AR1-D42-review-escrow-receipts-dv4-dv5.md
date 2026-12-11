# AR1 — Non-Author Security Review (D42): Escrow, Receipts, DV4 & DV5 Task A

- **Task IDs:** `AR1` (R1, R2, R3), D42 review of `DV4` (PR #237: `345974e`, `02dca41`) and `DV5 Task A` (`GET /api/procurements/:id`)
- **Blueprint Sections:** 6.2, 6.5, 6.7, 6.8, 7, 11, 13
- **Reviewer (Non-Author per D42 / D73):** Afnan
- **Date:** 2026-12-11 (R1/R2 initially reviewed 2026-12-09; R3 DV4 & DV5 Task A completed 2026-12-11 on `development @ f9eb566`)
- **Code Modified:** None (read-only security review per AR1 rules; Divejikan's code and Blueprint untouched).

---

## 1. Scope Reviewed

| ID | Scope | Files Checked |
|---|---|---|
| **R1** | Escrow preparation, inspection, submission & reconciliation | `apps/api/src/escrow-prepare.ts`, `apps/api/src/chain-actions.ts`, `apps/api/src/execute.ts`, `apps/api/src/escrow-lifecycle.ts`, `services/chain/src/inspect-submit-tx.ts`, `services/chain/src/reconcile-tx.ts` |
| **R2** | Receipt generation & verification | `apps/api/src/receipts.ts`, `GET /api/receipts/:id/verify` in `apps/api/src/app.ts`, `tools/verifier/src/verify.ts` |
| **R3 (DV4 PR #237)** | Live Preprod fixes (`345974e`, D83) & live proof evidence (`02dca41`) | `apps/api/src/app.ts`, `packages/shared/src/gateway.ts`, `apps/web/lib/dv3-flows.ts`, `apps/web/app/components/ApprovalPanel.tsx`, `apps/web/app/components/CardanoEscrowCard.tsx`, `apps/web/app/components/EscrowLifecycleTracker.tsx`, `docs/DECISIONS.md` (D83), `docs/evidence/DV4-live-preprod-proof.md` |
| **DV5 Task A** | Owner-scoped procurement detail summary route | `GET /api/procurements/:id` in `apps/api/src/app.ts:570-622` |

---

## 2. Ranked Findings

### Finding 1 — [MEDIUM / FIX-OPTIONAL] Refund Check 5 in `tools/verifier` checks buyer address without verifying refunded lovelace amount
- **File & Lines:** `tools/verifier/src/verify.ts:954-956`
- **Rule / Blueprint:** Blueprint Section 6.8 (independent receipt verification)
- **Failing Scenario:** For `outcome === "released"` (`verify.ts:880-884`), Check 5 verifies both the recipient payment key hash (`lockDatum.supplier`) **and** `o.lovelace >= lockDatum.lockedAmountLovelace`. For `outcome === "refunded"` (`verify.ts:954-956`), `paysBuyer` checks `extractTestnetPaymentKeyHash(o.address) === lockDatum.buyer` without checking lovelace value. A malformed refund tx returning minimal lovelace dust to the buyer while routing remaining funds elsewhere would pass Check 5.
- **Suggested Fix (for author / Abdul decision):** Add `o.lovelace >= lockDatum.lockedAmountLovelace` on the buyer output check, matching release Check 5 and the Aiken validator.

### Finding 2 — [MEDIUM / FIX-OPTIONAL] `loadSucceededLockContext` allows preparing a second settlement tx while a release/refund is already `EXECUTING` / `UNKNOWN`
- **File & Lines:** `apps/api/src/escrow-prepare.ts:165-173`
- **Rule / Blueprint:** Blueprint Section 6.7 (single-settlement guarantee)
- **Failing Scenario:** `prepareEscrowLock` (`escrow-prepare.ts:221-234`) and `inspectionReader` (`chain-actions.ts:64-67`) guard with `status IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')`, whereas `loadSucceededLockContext` (`escrow-prepare.ts:169`) checks only `status = 'SUCCEEDED'`. While a release is `EXECUTING` or `UNKNOWN`, prepare can still build an unsigned refund/release tx, though `POST /api/actions/execute` will fail closed with `TX_MISMATCH` via `inspectionReader`.
- **Suggested Fix (for author / Abdul decision):** Change `escrow-prepare.ts:169` to `AND status IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')` so prepare-time matches execute-time.

### Finding 3 — [LOW / NOTE] `verifyStoredReceipt` returns `verification_receipt` JSON even when `verdict` is `REJECTED` or `UNVERIFIABLE`
- **File & Lines:** `apps/api/src/receipts.ts:558-565`
- **Scenario:** When `row.view === "verification"`, `verifyStoredReceipt` includes `verification_receipt: receiptObj` regardless of verdict. Callers must gate on `verdict === "VERIFIED"`, not presence of `verification_receipt`. Acceptable as-is for offline CLI tamper inspection if documented.

### Finding 4 — [LOW / NOTE] `GET /api/procurements/:id` passes `chain` and `onSettlementSucceeded` to `getEscrowLifecycle`
- **File & Lines:** `apps/api/src/app.ts:600-605` (DV5 Task A)
- **Scenario:** `GET /api/procurements/:id` is owner-scoped (`sessionOwner(request)` -> `401`, `getOwnedProcurement` -> `404`), passes server-derived `ownerId` to every query helper, and validates output via `procurementDetailResponseSchema.parse(...)`. Passing `onSettlementSucceeded` into `getEscrowLifecycle` on a `GET` is idempotent and safe, though mildly non-pure for an HTTP `GET`.

---

## 3. Mandatory AR1 & REVIEW.md Checklist

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Escrow txs built from stored action + server config only, never request fields (D45) | **PASS** | `app.ts:846-914` uses strict `{ action_id }` schema; `escrow-prepare.ts` loads strictly from DB scoped to session `ownerId`. |
| 2 | `inspectSignedTx` runs before any state change; mismatch changes nothing | **PASS** | `execute.ts:268-289` runs `inspectForTransition` in Phase 1 before any transition and rolls back on mismatch. |
| 3 | Only `POST /api/actions/execute` submits a tx; the 3 escrow routes only prepare | **PASS** | `app.ts:846-914` only prepares; `dv3-flows.ts:1370-1372` (`partialSign: input.kind !== 'lock'`) only signs via CIP-30 `signTx`, never calls `wallet.submitTx`. |
| 4 | Tx ID stored before submit; cannot be recorded twice; retry never creates second tx | **PASS** | `execute.ts:298-312` persists `external_ref` + `chain_transactions` (`ON CONFLICT DO NOTHING RETURNING id`) before Phase 2 submit; `reconcileAction` verifies identical `txId`. Confirmed live in DV4 Run B2 (`7b04a37e...917`, 1 row, zero duplicates). |
| 5 | Commitment salt never goes on-chain, into logs, or into evidence | **PASS** | `app.ts:408-430` (D83) returns only public `approval_nonce` and `approval_expires_at` from `canonicalPayload`, never `commitment_salt`. `DV4-live-preprod-proof.md` contains no salts, seeds, or secrets. |
| 6 | Receipt `verification` view strips business data; unreachable chain API gives `UNVERIFIABLE`, never `VERIFIED` | **PASS** | `receipts.ts:341-372` strips business data; `verify.ts:930-938` returns `UNVERIFIABLE` on API failure or shallow confirmations. |
| 7 | A hash alone is not presented as proof; labels match Blueprint §13 | **PASS** | `DV4-live-preprod-proof.md`, `CardanoEscrowCard.tsx`, and `EscrowLifecycleTracker.tsx` explicitly state buyer-controlled Preprod prototype, no LKR/ADA conversion, and Check 6 Midnight limitation. |
| 8 | Shared contract changes recorded in `docs/DECISIONS.md` | **PASS** | `packages/shared/src/gateway.ts` additive `approval_nonce` / `approval_expires_at` documented in **D83**; DV5 response shape documented in **D66–D70**. |
| 9 | DV5 Task A (`GET /api/procurements/:id`) owner isolation | **PASS** | `app.ts:570-622` enforces `sessionOwner(request)` (`401`), UUID validation (`400`), `getOwnedProcurement` (`404`), and passes server-derived `ownerId` to all helpers. |

---

## 4. Review Disposition Table

| # | Scope | Severity | Suggested Action |
|---|---|---|---|
| 1 | R2 (`tools/verifier/src/verify.ts:954-956`) | MEDIUM (non-blocking for DV4) | Check `o.lovelace >= lockDatum.lockedAmountLovelace` on buyer refund output (Abdul decides). |
| 2 | R1 (`apps/api/src/escrow-prepare.ts:165-173`) | MEDIUM (non-blocking; execute already guards) | Expand `loadSucceededLockContext` guard to `IN ('EXECUTING', 'UNKNOWN', 'SUCCEEDED')` (Abdul decides). |
| 3 | R2 (`apps/api/src/receipts.ts:558-565`) | LOW / NOTE | Document that callers must check `verdict === "VERIFIED"`, not presence of `verification_receipt`. |
| 4 | DV5 Task A (`apps/api/src/app.ts:600-605`) | LOW / NOTE | No action required; owner-scoped and idempotent. |

**VERDICT:** **READY** — Non-author D42 security review complete for **AR1 (R1, R2, R3 / DV4 PR #237)** and **DV5 Task A (`GET /api/procurements/:id`)**. Zero BLOCKERs found; Findings 1–2 are logged for Abdul/Divejikan's disposition.
