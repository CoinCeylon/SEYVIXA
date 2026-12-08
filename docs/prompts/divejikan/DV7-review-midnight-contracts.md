# DV7 — Second review (D42) of Afnan's Midnight and Cardano contract work

**Status: ASSIGNED by Abdul (8 Dec).** This card produces a written review, not features. It can run alongside DV4 and DV5. Plan first: list the order you will review and what you will check.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md`, `docs/prompts/REVIEW.md` and this card. Fresh session per review. Do only this task, then stop and report.

## Task

- **Task ID:** DV7
- **Owner:** Divejikan
- **Buddy:** Abdul reads your findings and decides
- **Target:** 9 Dec

## Why this exists

Security-critical paths need a review by someone other than the author (D42). Afnan wrote the Aiken validator in `contracts/cardano`, the Midnight contract and the supplier verification route logic. Afnan's T5.4-R work changes `apps/api/src/supplier-verify.ts`.

## What to review

| ID | Scope | Where |
|---|---|---|
| R1 | Aiken escrow validator: release needs the buyer signature and pays the supplier, refund needs a validity range after the deadline and the buyer signature, and the datum commitment | `contracts/cardano/validators/escrow.ak`, `contracts/cardano/DATUM_SPEC.md` |
| R2 | Supplier verification route and Midnight adapter | `apps/api/src/supplier-verify.ts`, `POST /api/suppliers/:id/verify` in `apps/api/src/app.ts` |
| R3 | Afnan's T5.4-R pull request, when it is open | Afnan's T5.4-R branch |
| R4 | Afnan's T6.5-R reconciliation note | `docs/evidence/T6.5-cardano-refund.md` |

## What to check (security first)

- Validator: release cannot succeed without the buyer signature. Refund cannot succeed before the deadline. A refund cannot pay someone other than the buyer. The datum cannot be changed by the spender.
- Supplier verify: owner identity comes only from the session. A challenge is single-use and bound to one procurement and one supplier. A challenge cannot be replayed on another procurement. The route fails closed when the indexer is unreachable or the contract address differs.
- Level labels follow Blueprint Section 13. Level 1 is shown only after a real Preview transaction is confirmed. A hash alone is not shown as proof that an event happened.
- Evidence files claim only what was run, and say what was not run.
- No seed phrase, private key or `.env` content in the diff.

## Deliverables

- A written review in each pull request, findings ranked by severity, or "no findings" with the list of what you checked.
- For each finding: file and line, the failing scenario, and a suggested fix. Do not push the fix on Afnan's branch. Abdul decides.

## Must not do

Merge the PR. Edit Afnan's code or the validator. Change a label or the Blueprint. Add features.

## Definition of done

Review posted. Abdul has the list of findings. Stop and report.
