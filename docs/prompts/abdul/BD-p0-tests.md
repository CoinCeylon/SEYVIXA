# BD — P0 and P1 test pack (gateway)

**Status: READY after BA, BB and BC are merged and Abdul says go.** Plan first. No code before Abdul approves the plan.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Goal

One place where the demo's safety claims are tested end to end on the real code and a real database. Each test is named after its P0 or P1 id, so the evidence list in the submission can point at it. `tests/p0/` also holds Prabhath's P0-3 test (T4.2); do not edit his file.

## P0 tests Abdul owns (guide Section 3 table)

| ID | Test |
|---|---|
| P0-1 | An agent asks for `payroll.csv`. The gateway denies it with `RESOURCE_OUT_OF_SCOPE`, a `policy_events` row exists, and the connector never returned the file. |
| P0-2 | An expired or revoked grant is denied. Includes a revoke between evaluate and execute. |
| P0-4 | A payload changed after evaluation or after approval is rejected (hash mismatch, wrong signature, changed transaction). |
| P0-5 | A direct connector call without the gateway credential fails. The agent process has no connector credential. |
| P0-6 | An interrupted execution followed by an idempotent retry causes no duplicate effect (with Divejikan's reconciliation, DV1). |

## P1 tests Abdul owns

Allowed search is allowed. Out-of-scope tool denied. Nonce reuse rejected. Wrong approval key rejected. Forged `owner_id` ignored or rejected. Wallet registration for the wrong address rejected. Script address rejected.

## Rules

- Real Postgres. Mock only the external edge (chain submitter, connector HTTP) and say so in the test name.
- A test that cannot fail does not count. For each P0, show that the test fails when the protection is removed (describe how you checked, for example by a temporary change that you revert).
- Put the run command and the result table in `docs/evidence/p0-p1-results.md` (test names, pass or fail, date, commit). Real results only.
- No new code in `apps/api` except small test helpers. If a P0 reveals a bug, stop, report it, and fix it in its own PR.

## Read first

`docs/guide.md` Section 3 (test table), `apps/api/src/*.test.ts` (reuse the helpers), `services/connectors`, `tests/p0/` if present. Blueprint 9.

## Definition of done

`pnpm test` runs the pack. Evidence file written. STATUS updated. Stop and report.
