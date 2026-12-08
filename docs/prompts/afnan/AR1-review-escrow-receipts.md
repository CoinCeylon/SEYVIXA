# AR1 — Second review (D42) of Divejikan's escrow and receipt code

**Status: ASSIGNED by Abdul (8 Dec).** This card produces a written review, not features. It can run alongside T5.4-R. Plan first: list the order you will review and what you will check.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md`, `docs/prompts/REVIEW.md` and this card. Fresh session per review. Do only this task, then stop and report.

## Task

- **Task ID:** AR1
- **Owner:** Afnan
- **Buddy:** Abdul reads your findings and decides
- **Target:** 9 Dec

## Why this exists

Security-critical paths need a review by someone other than the author (D42). Divejikan wrote `services/chain`, the receipt generator and the DV4 changes. Branch protection is off, so this is enforced by hand.

## What to review

| ID | Scope | Where |
|---|---|---|
| R1 | Escrow preparation and chain service: `buildLockTx`, `buildReleaseTx`, `buildRefundTx`, `inspectSignedTx`, `submitTx`, `reconcileChainTx` | `services/chain/**`, `apps/api/src/escrow-prepare.ts`, `apps/api/src/chain-actions.ts` |
| R2 | Receipt generation and the verify route | `apps/api/src/receipts.ts`, `GET /api/receipts/:id/verify` in `apps/api/src/app.ts`, `tools/verifier` |
| R3 | The DV4 pull request, when it is open: any fix Divejikan made while running the live proof | Divejikan's DV4 branch |

## What to check (security first)

- Escrow transactions are built from the stored action and server configuration only, never from request fields (D45).
- `inspectSignedTx` runs before any state change. A mismatch changes nothing.
- Only `POST /api/actions/execute` submits a transaction. The three escrow routes only prepare.
- The transaction id is stored before submit. A recorded id cannot be recorded twice. A retry does not create a second chain transaction.
- The commitment salt never goes on-chain, and is not written to logs or evidence.
- Receipt `verification` view strips business data. The receipt cannot say `VERIFIED` without all checks passing. An unreachable chain API gives `UNVERIFIABLE`, never `VERIFIED`.
- A hash alone is not presented as proof that an event happened.
- Labels match what is built (Blueprint Section 13).

## Deliverables

- A written review in the pull request, findings ranked by severity, or "no findings" with the list of what you checked.
- For each finding: file and line, the failing scenario, and a suggested fix. Do not push the fix yourself on Divejikan's branch. Abdul decides.

## Must not do

Merge the PR. Edit Divejikan's code. Change a label or the Blueprint. Add features.

## Definition of done

Review posted. Abdul has the list of findings. Stop and report.
