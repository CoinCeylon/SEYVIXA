# DV6 — Second review (D42) and mentoring

**Status: DRAFT. Not assigned until Abdul tells you.** This bundle writes review notes, not features. It can run alongside DV4 and DV5. Plan first: list the order in which you will review and what you will check.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md`, `docs/prompts/REVIEW.md` and this card. Fresh session per review. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at High).
- **Buddy:** Abdul reads your findings and decides.
- **Target:** reviews of the Abdul PRs by 8 Dec. Mentoring replies within a few hours (guide, Section 3).

## Why this exists

Security-critical paths (`apps/api`, `tools/verifier`, `keys/`, `tools/keygen`, `contracts/cardano`, escrow and receipt code) need a review by someone other than the author (D42). Branch protection is not set, so this is enforced by hand. Abdul wrote and reviewed his own execute and escrow code with fresh AI sessions only. A human second reader is still missing.

## Tasks in this bundle

| ID | Task | Acceptance criteria |
|---|---|---|
| R1 | Review PR #99 (BB: API start-up, config, pooled transaction, compose, wallet setup script, Dockerfile) | A written review in the PR with findings ranked by severity, or "no findings" with the list of what you checked |
| R2 | Review PR #79 and PR #97 (BA: real executors, pre-submit inspection, reconciliation, and the review fixes). You merged #79; read #97 and the merged result on `development` | Same format. Focus on the points below |
| R3 | Review the open PRs of Prabhath and Shahnas as the guide already requires. Answer their questions | Each PR gets a review or a reply within a few hours. You do not merge. Abdul merges |

## What to check in R1 and R2 (security first)

- Owner identity: nothing takes the owner from a request field. Only the session.
- Only the gateway executes protected actions. No route submits a transaction except execute.
- `inspectSignedTx` runs before any state changes. A mismatch changes nothing (`TX_MISMATCH`).
- The transaction id is stored before submit. An already-recorded id cannot be recorded twice.
- Reconciliation: confirmed gives `SUCCEEDED`, found stays `UNKNOWN`, not found inside the window resubmits the identical transaction only, after the window `FAILED`, a read error changes nothing.
- Release and refund without a ticket work for the owner session only. An agent without a ticket gets 400.
- Config refuses missing and placeholder values and never prints a value. No secret is logged.
- `.dockerignore` and the compose file: no secret copied into the image, the connectors have no published port, the API listens on `127.0.0.1` on the host.
- Test networks only. No key, seed phrase or API key in the diff or in test fixtures.

## Rules for a review

- Read the diff and the tests. Run the tests on your machine (database needed).
- Report a problem with the file, the line, the input that breaks it and what happens. A guess is marked as a guess.
- Do not fix the author's code in your review. Write the finding. The author or Abdul fixes it.
- Do not approve what you did not read. Say which files you did not cover.
- Conflicts with the Blueprint are reported to Abdul, never resolved silently.

## Must not do

New features. Editing a PR branch you review. Merging. Changing `docs/DECISIONS.md` (Abdul decides every entry).

## Definition of done

One review comment per PR in GitHub, plus a short summary for Abdul: PR number, verdict (no findings, findings, or blocked), the top finding if any, and the files not covered. Stop and report.
