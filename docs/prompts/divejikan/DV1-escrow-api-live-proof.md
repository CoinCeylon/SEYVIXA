# DV1 — Escrow prepare endpoints, chain reconciliation and a live Preprod proof (T7.6, T7.7)

**Status: DRAFT. Not assigned until Abdul merges PR #77 and this card, and tells you.** Plan first. No code before Abdul approves your plan. `apps/api` is security-critical: Abdul reviews this PR (D42).

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at High).
- **Buddy:** Afnan (validator behaviour). Abdul reviews.
- **Target:** T7.6 4 Dec, T7.7 5 Dec, live proof 6 Dec.

## Tasks in this bundle

| ID | Task | Acceptance criteria (guide) |
|---|---|---|
| T7.6 | Escrow prepare endpoints `POST /api/escrows`, `POST /api/escrows/:id/release`, `POST /api/escrows/:id/refund`. Each requires an evaluated `action_id`, builds from the stored action only, returns an unsigned transaction, never submits | Request fields cannot change the transaction |
| T7.7 | Chain reconciliation for P0-6 in `services/chain`: look up the stored transaction id, handle confirmed, not found with the window open (identical resubmit is safe), not found after the window (failed) | An interrupted execution is retried without a duplicate transaction |
| Live proof | On Preprod with test ADA: lock with the commitment salt saved, then release. A second escrow: lock with a short deadline, then refund after the deadline. Evidence in `docs/evidence/` with transaction ids and explorer links | The salt is saved, so Check 4 of the verifier can pass. No live refund exists yet |

## Read first

`services/chain/src` (`lock-tx.ts`, `settlement-tx.ts`, `inspect-submit-tx.ts`, `tx-status.ts`), `apps/api/src/app.ts`, `actions.ts`, `approvals.ts`, `execute.ts`, `owner-scope.ts`, `contracts/cardano/DATUM_SPEC.md`, `docs/evidence/T6.4-cardano-testnet.md`. Blueprint 6.2, 6.5, 6.7, 7 (the paragraph on the three escrow endpoints), 11 (what is not claimed).

## Already decided (do not redo)

- These three routes are in Blueprint Section 7. Add no others.
- The owner comes from the session only. The body carries only the `action_id`. The route loads the stored action, builds the transaction with your existing builders, and returns it unsigned. It never submits (execute does, Abdul's BA bundle).
- Release and refund copy the lock's payload, hash and salt (D46). The route refuses them until the lock action has SUCCEEDED.
- Buyer key hash comes from the owner record (registered in T2.2). The commitment salt never goes on-chain.
- Use `ESCROW_LOCK`, `ESCROW_RELEASE`, `ESCROW_REFUND` actions. No new reason codes (D4). Use the existing ones.
- Reconciliation (T7.7) is a function in `services/chain`. Abdul wires it into execute in BA. Do not edit `apps/api/src/execute.ts`.
- Never print or commit a seed phrase, a private key or an API key. Test networks only.

## Must not do

New endpoints, tables, modules or networks. Submitting from the prepare routes. Taking any field of the transaction from the request. Reusing the lost salt from the old run.

## Tests

- T7.6: the same stored action gives the same unsigned transaction. A body with extra fields is rejected (strict). Another owner's `action_id` gives 404. A pending, unapproved or wrong-type action is refused. Release before lock success is refused.
- T7.7: confirmed, not found with the window open, not found after the window, API down (unverifiable, not failed). Fakes for the chain reader. Prove no second transaction is ever built.
- Live proof: manual run, results recorded. Say honestly what was run and what was not.

## Definition of done

Tests and `tsc` green. Evidence files written. `docs/STATUS.md` rows updated for `services/chain` and Cardano escrow. Review output of `docs/prompts/REVIEW.md` pasted in the PR. Stop and report.
