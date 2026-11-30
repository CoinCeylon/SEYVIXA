# DV4 — Readiness and TTL fix review

Task DV4; Blueprint Sections 6.2, 6.5, 6.7, 6.8 and 11.
Review performed in a fresh read-only agent session using `docs/prompts/REVIEW.md`.
This is an automated code review, not Abdul's live-run sign-off or the independent human security review required before merge.

## Reviewer output

### 1. DEVIATIONS from the Blueprint or task card

None found in the implementation changes checked. The TTL guard enforces execution-time validation before consuming approval. Building the release fixture at its execution time preserves the release/refund exclusion test.

The short-deadline requirement conflicts with existing D45's fixed seven-day deadline. The evidence identifies this conflict and leaves it for Abdul/Afnan; the diff does not bypass D45.

### 2. INVENTED APIs

None found. No endpoints, tables, columns, shared fields, dependencies or versions were added. The TTL conversion uses the existing imported Mesh function.

### 3. SCOPE CREEP

None found. DV4 explicitly permits a discovered gateway bug to become a separate small fix with a test. Keep the TTL fix and its regression test in their own commit, as the card requires for `apps/api` changes.

### 4. OVER-CLAIMS

None found. The STATUS changes and evidence distinguish automated tests, startup readiness and read-only chain access from live gateway execution. They explicitly withhold a live `VERIFIED` claim and identify the incomplete Midnight test prerequisites.

### 5. SECURITY RULE BREAKS

None found in the reviewed changes. The guard rejects elapsed/equal TTL before transition; the regression checks that rejection preserves approval and permits the original valid transaction with the same ticket. No secret material appears in the reviewed diff or evidence.

The D42 independent human review requirement remains applicable before merging this security-critical gateway fix.

### 6. MISSING EVIDENCE

**Finding 1 — BLOCKER: DV4's live acceptance criteria remain unmet.**

Files in the original review snapshot: `docs/evidence/DV4-live-preprod-proof.md:6`, `:77`, `:81`, `:87`; `docs/STATUS.md:52`.

Exact new evidence:

> No DV4 lock, release, refund, receipt verification or live interrupted-execution run was performed.

Quote from the STATUS diff:

> No DV4 transactions, live receipt or live P0-6 recovery are claimed.

Rules: DV4's three acceptance-criteria rows; Blueprint Sections 6.7, 6.8 and 11, including P0-6.

There is no salt-saved gateway lock/release, separate lock/refund, six-check live receipt output, or interrupted-execution recovery proving one chain transaction and terminal success. Automated results cannot satisfy those manual criteria. Obtain the outstanding sign-off and prerequisites, resolve the deadline conflict with Abdul/Afnan, and record the actual runs. Until then, present this work as readiness plus a prerequisite fix, with DV4 incomplete.

**Finding 2 — FIX: The required evidence artifact is omitted from the Git change set.**

Files in the original review snapshot: `docs/STATUS.md:52`; `docs/evidence/DV4-live-preprod-proof.md:1`.

Quote from the diff:

> [DV4 evidence](DV4-live-preprod-proof.md)

Rule: DV4 Deliverables requires `docs/evidence/DV4-live-preprod-proof.md`.

The file exists locally but `git check-ignore -v` confirms `.gitignore:33` excludes it, and it is absent from `git status --short` and the diff. Include this exact evidence file explicitly in the proposed commit so the new STATUS link and required deliverable accompany the change.

### 7. SHARED CONTRACT CHANGES

None found. No shared types, reason codes, interface signatures or schema changed; no new DECISIONS entry is required for this guard.

| Finding | Severity | Required action |
|---|---|---|
| 1 | BLOCKER | Complete and record the authorized live DV4 runs, or scope the proposed change explicitly to readiness and the separate TTL fix while leaving DV4 open. |
| 2 | FIX | Explicitly include the ignored DV4 evidence file in the Git change set. |

No implementation defect was identified in the separately committable TTL fix. Test results were supplied by the author; this review inspected code and evidence without rerunning tests or changing files.

**NOT READY for review by the buddy (and by Abdul if security-critical).**

## Author responses and disposition

1. Accepted. The proposed branch/PR is explicitly **DV4 readiness and an expired-transaction fix**, not DV4 completion. Live proofs remain open and the PR stays draft. No signing or submission proceeds before Abdul's sign-off and wallet registration confirmation. The missing supplier payees and short-deadline conflict are recorded for resolution before live runs. D42 review remains required before merge.
2. Accepted. The exact evidence file and this review record are explicitly force-added despite the existing docs ignore rule. No general ignore exception is added, and no local logs, settings or private receipts are included.

After this initial review, the branch was updated to development `430e5a2`, preserving BC2/BC3/BD changes. The STATUS conflict retained the incoming P0/P1 and connector rows and this task's chain/receipt/readiness updates. API now passes 320 + 30 tests; shared, verifier, web and all six typechecks were rerun successfully. The TTL implementation is unchanged.

## Final staged-diff re-review

Reviewed the final staged changes against `origin/development` (`430e5a2`). No remaining implementation or documentation FIX found.

1. DEVIATIONS: None found in the scoped readiness and TTL changes.
2. INVENTED APIs: None found.
3. SCOPE CREEP: None found. Keep the TTL implementation and regression test in a separate commit, as DV4 requires.
4. OVER-CLAIMS: None found. Evidence clearly identifies incomplete live work, test skips and missing Midnight build prerequisites.
5. SECURITY RULE BREAKS: None found. D42 review by Abdul remains required before merge.
6. MISSING EVIDENCE: Full DV4 live acceptance evidence remains missing, explicitly outside the completion claim of this draft.
7. SHARED CONTRACT CHANGES: None found.

The updated STATUS preserves the incoming P0/P1 and connector rows. API results consistently state 320 parallel plus 30 serial tests; the evidence distinguishes suites rerun after updating the base. Both evidence documents are staged. Test results remain author-supplied; this review did not rerun tests.

| Finding | Severity | Final disposition |
|---|---|---|
| 1 — Missing live DV4 proof | BLOCKER for full DV4 completion | Remains open. The explicitly scoped readiness/fix draft may proceed to review; it must not close DV4 or claim live acceptance. |
| 2 — Evidence omitted from Git | FIX | Resolved: the exact evidence file and review record are staged. |

READY for buddy and Abdul review of the separately scoped readiness/TTL draft. Full DV4 remains incomplete.
