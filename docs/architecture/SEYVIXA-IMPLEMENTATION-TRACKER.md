# SEYVIXA Implementation Tracker

Created 2026-12-12 on branch `feat/next-gen-baseline`, cut from `origin/main` at `3a98255`.
This file records only what was executed or observed. Anything not run is marked `NOT-RUN`.
Task IDs follow the "Master Engineering Evolution Initiative (v2)" brief (Stage 0 to Stage 4).

## 1. Verification of the brief's claims

| # | Claim in the brief | Result | Evidence (observed 2026-12-12) |
|---|---|---|---|
| 1a | `development` is behind `main` | CONFIRMED | `git rev-list --left-right --count origin/main...origin/development` returned `6 0`: `main` has 6 commits that `development` lacks, `development` has none that `main` lacks. |
| 1b | Latest `main` is `75bad0f` | REFUTED (stale) | `origin/main` is `3a98255` ("docs(d42): record AR1 Packet A non-author review sign-off (Afnan)"). `75bad0f` is its parent. |
| 1c | No open PRs | REFUTED | PR #285 is open: "feat(midnight): exact structured ledger-state binding & standalone credential verifier (1A)", head `feat/midnight-trust-model`, author `divejikan-yuvarajah`, 0 reviews, check `integrity-and-tests` SUCCESS. It already covers most of workstream 1A. |
| 2a | `docs/STATUS.md` is stale | CONFIRMED | Header says "Last updated: 11 Dec 2026 (synced with `main` after PRs #237 ... #249)". `main` has since merged #250 to #284. |
| 2b | `CURRENT-ARCHITECTURE-AUDIT.md` is stale (older commit, 10 migrations vs 11) | CONFIRMED | Audit cites `origin/development` `d843d74` and "`0001_init.sql` through `0010_budget_release_outbox.sql` (10 ...)". `apps/api/migrations/` holds 11 files, the last is `0011_agent_registry.sql`. |
| 3 | `createMidnightPreviewVerifier()` matches supplier and nonce by string inclusion over serialized state | CONFIRMED on `main`; fix pending in PR #285 | `apps/api/src/supplier-verify.ts` lines 175-183 lower-case `JSON.stringify(matchingAction.state)` and use `.includes()` for supplier id, supplier hex, UUID hex and nonce. |
| 4 | A Midnight Preview proof was demonstrated while the issuer is simulated | CONFIRMED as documented; NOT independently re-run here | README rows 70, 87 and 305 and `docs/evidence/T5.4-midnight-eligibility.md` cite a Preview tx `fe55976b...7c4e57` labelled "simulated issuer". I did not query the indexer, so the on-chain facts stay `UNVERIFIABLE` until the 1A verifier or an indexer query can check them. No ad hoc queries. |
| 5 | README's 48/48 adversarial count matches what the suites run | PARTIALLY CONFIRMED | `run-cli.ts` printed `"passed": "25/25"`. `run-sourcex-cli.ts` printed `"passed": "15/15"`. `trust-arena.test.ts` lines 36-37 assert QuoteShield 8/8. 25+15+8 = 48. README line 90 and 214 also name ActionTwin inside the 48, but ActionTwin has its own 7 scenarios (`actiontwin-scenarios.ts`) that are not in that sum. The number is right, the grouping text is misleading. |
| 6 | Grant-revocation concurrency hardening is documented as outstanding | CONFIRMED as documented, REFUTED as a code gap | `threat-model-stride.md` row E said a row lock was a future item. The code already has it: `apps/api/src/execute.ts` line 182 runs `SELECT 1 FROM agent_grants ... FOR UPDATE` and `loadValidGrant` re-validates in the ticket-consuming transaction. My first version of this row said no `FOR UPDATE` existed on grants; that was wrong (I truncated a `grep` with `head`). PR #287 adds a two-connection test (passes on main, fails if the lock is removed) and fixes the doc. |
| 7a | #265, #267-#271 were self-merged without review | CONFIRMED | `gh pr view`: for all six, author = mergedBy = `divejikan-yuvarajah`, `reviews` empty. |
| 7b | #268 merged without CI | REFUTED | #268 shows one check with conclusion SUCCESS. (Whether that check was the full current job is not established.) |
| 8 | Earlier audits found CI lacked Postgres-backed tests and `next build` | REFUTED for current `main` | `.github/workflows/ci.yml` on `3a98255` has a `postgres:16-alpine` service, `pnpm migrate`, `@seyvixa/api` and `@seyvixa/budget` tests, and `next build --webpack`. `git log -S` shows the Postgres service, the API test step and the `next build` step were all first added by commit `3f71798` ("chore(audit): extend CI with Postgres/API/budget/web-build ..."), merged as PR #280 (merge commit `64c4252`, 2026-12-12T00:52:14Z). Before that commit CI did not run them, so the earlier audits were right at the time. |
| 9 | Branch protection is missing | UNVERIFIABLE | `gh api .../branches/<b>/protection` returns 404 for both branches, which means either no protection or no admin visibility. `gh api .../branches/main --jq .protected` and the same for `development` both return `false`; `gh api .../rulesets` returns `[]`. These are consistent with no protection but do not prove it. Abdul must confirm in repository Settings > Branches and Rules. |

## 2. Baseline (clean checkout of `3a98255`, throwaway database)

Two runs. Run A is on the local machine under **local Node 24.10.0** (CI requires `>=26.13.1`, pnpm printed an unsupported-engine warning), so it is not CI-equivalent. Run B repeats the suites under **Node 26.13.1** (see "Run B" below).

Environment notes for run A:
- pnpm was not on PATH. It was run as `npx --yes pnpm@12.23.0 ...` (version matches the CI pin).
- Database: a new container `postgres:16-alpine` on `127.0.0.1:55432`, empty, created for this run. The developer's registered database on port 5432 was not touched, and `pnpm seed` was not run.
- `pnpm install --frozen-lockfile --ignore-scripts`: OK.

| Step | Command | Result |
|---|---|---|
| Typecheck, all workspaces | `pnpm -r --if-present typecheck` | PASS (no errors printed) |
| shared / chain / web / verifier / agents / connectors tests | `pnpm --filter @seyvixa/<name> test` | each reported `ℹ fail 0` |
| Migrations | `pnpm migrate` (DATABASE_URL = throwaway DB) | `done: 11 applied, 0 already applied` |
| API tests | `pnpm --filter @seyvixa/api test` | two summaries printed: tests 419 / pass 419 / fail 0 / skipped 0, and tests 50 / pass 50 / fail 0 / skipped 0 (I did not inspect which script step prints which; both have 0 failures) |
| Budget tests | `pnpm --filter @seyvixa/budget test` | tests 34, pass 34, fail 0 |
| Web build | `pnpm --filter @seyvixa/web exec next build --webpack` | completed, routes listed, no error |
| Repo secret scan | `node scripts/secret-scan.mjs` | PASS, 679 tracked files |
| Receipt fingerprint / dockerignore guards | `node scripts/verify-receipt-fingerprint.mjs`, `node scripts/check-dockerignore.mjs` | both VERIFIED |
| Gitleaks, full history | `gitleaks detect --redact` v8.24.2 via Docker, over the main working repo's git data | 333 commits scanned, "no leaks found" |
| TrustArena CLIs | `node src/trust-arena/run-cli.ts`, `run-sourcex-cli.ts` | 25/25 and 15/15 |

Pre-existing failures: none observed.

### Run B: Node 26.13.1 (`node:26.13.1-bookworm` Docker image, Linux, pnpm 12.23.0, `git archive` of `3a98255` plus the tracker commit, fresh `postgres:16-alpine` container)

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile --ignore-scripts` | OK |
| Typecheck, all workspaces | 0 lines matching `error TS` |
| shared | 65 tests, 65 pass, 0 fail |
| chain | 38 tests, 37 pass, 0 fail (one test neither passed nor failed; I did not check whether it is a skip or a live-gated test) |
| web | 167 tests, 167 pass, 0 fail |
| verifier | 24 tests, 24 pass, 0 fail |
| agents | 43 tests, 43 pass, 0 fail |
| connectors | 17 tests, 17 pass, 0 fail |
| `pnpm migrate` | 11 applied |
| API | 419/419 and 50/50 pass, 0 fail |
| budget | 34/34 pass, 0 fail |
| `next build --webpack` | exit 0 |
| fingerprint and dockerignore guards | VERIFIED |
| `secret-scan.mjs` | not usable in this run: it calls `git ls-files` and the archive has no `.git`. Run A result (PASS, 679 files) stands. |

This run is CI-equivalent for Node version and OS family (CI uses `ubuntu-latest`), not for the exact runner image. Docker image build, `pnpm audit`, SBOM and load tests stay `NOT-RUN` and belong to Stage 1D.
Not run in this baseline: Docker image build, interview-evidence validators (`scripts/validate-*.mjs`), load tests, `pnpm audit`, SBOM. Status `NOT-RUN`.

## 3. CI coverage audit (`integrity-and-tests`, `.github/workflows/ci.yml`)

Runs: gitleaks full history; receipt-fingerprint, dockerignore and secret-scan guards; SME evidence validators; typecheck; unit suites for shared, chain, web, verifier, agents, connectors; migrations plus API (src, p0-tests, committed-tests) and budget tests against a Postgres service; `next build --webpack`.
Gaps (none require removing anything): no Docker image build and no check that secrets are excluded from the image; no dependency audit or SBOM step; no load or concurrency job; Node pinned to `26.13.1`, which differs from some developer machines.

## 4. Work in flight (do not duplicate)

| Item | Owner | State | Note |
|---|---|---|---|
| PR #285, workstream 1A (structured ledger-state binding, standalone credential verifier) | `divejikan-yuvarajah` | open, CI green, no review | Needs a non-author D42 review. Not reviewed here. |
| Local branch `feat/refund-verifier-path` with uncommitted edits to `refund-lifecycle.ts`, its test, the live-refund runbook, and untracked `tools/verifier/tamper/refund-verifier.test.ts` | local developer | uncommitted | This is workstream 1B. It was left untouched. |
| Local branches `docs/divejikan/*`, `feat/divejikan/*` with attached worktrees | local developer | various | Not touched. |

## 5. Task table

Status values: `DONE-VERIFIED`, `PARTIAL`, `BLOCKED`, `SPEC-ONLY`, `NOT-DONE-BY-DESIGN`, `NOT-RUN`.

| ID | Task | Status | Evidence / blocker | Owner |
|---|---|---|---|---|
| S0.1 | Branch and PR baseline | DONE-VERIFIED | sections 1 and 4 | this session |
| S0.2 | Read docs and source | PARTIAL | README, STATUS, scorecard, STRIDE, CI, `supplier-verify.ts` read. Blueprint, gap map, roadmap, every workspace not yet audited in full. | this session |
| S0.3 | Baseline run | PARTIAL | section 2; Docker build, `pnpm audit`, SBOM, load tests `NOT-RUN` | this session |
| S0.4 | CI coverage audit | DONE-VERIFIED | section 3. Postgres and `next build` already present. | this session |
| S0.5 | Per-component architecture assessment | NOT-RUN | | open |
| 1A | Midnight trust model | PARTIAL | PR #285 open, no human review, needs a named non-author reviewer. Read-only AI pre-review (not a D42 sign-off) posted on the PR. No second 1A is being built and nothing is pushed to its branch. Real issuer custody, revocation registry, key rotation and a live Preview run are `BLOCKED` on credentials. UI stays Level 2 Simulated. | `divejikan-yuvarajah` |
| 1B | Refund lifecycle and refund verifier path | PARTIAL | uncommitted local work, deliberately not touched. No refund work until the owner pushes a draft PR; then it is reviewed against the 1B checklist. Live refund is `BLOCKED — needs funded Preprod wallet + human signature`. | local developer |
| 1C | Budget correctness and provenance | NOT-RUN | needs audit of `services/budget` | open |
| 1D-a | Grant-revocation row lock plus Postgres concurrency test | DONE-VERIFIED (test only) | lock already existed; PR #287 adds the test and corrects the STRIDE row. Test passes on main, fails when the lock is removed. No deadlock test across all lock paths yet. Needs non-author review. | this session |
| README-48 | README 48/48 wording fix | DONE-VERIFIED | claim 5; README lines 90 and 214 now state 25 + 15 + 8 and list ActionTwin's 7 separately | this session |
| 1D-b | Success-path load tests, 1,000+ requests per route | NOT-RUN | Stage 1D | open |
| 1D-c | `POST /api/escrows` fail-closed 501/503 | NOT-RUN here | PR #280 title says "fail-closed escrow 503"; not yet re-verified by test run | open |
| 1D-d | Dependency audit, SBOM | NOT-RUN | | open |
| 2A | Six AI module audit | NOT-RUN | | open |
| 2B | Innovation specs | NOT-RUN | | open |
| 2C | Adversarial plan | NOT-RUN | | open |
| 3 | Human-gated runbooks and packets | NOT-RUN | branch protection commands and D42 packet ranges are the first candidates | open |
| 4 | Final re-run and demo script | NOT-RUN | | open |

## 6. Human-only items identified so far

| Person | Action | Record completion by |
|---|---|---|
| Repository admin | Enable branch protection or a ruleset on `main` and `development` (required review, no self-approval, required check `integrity-and-tests`, no force-push). | Re-run the read-only `gh api` calls in section 1 row 9 and paste the output here. |
| Non-author reviewer | D42 review of PR #285 and of the self-merged PRs #265, #267-#271. | A review recorded on GitHub by that person. This tracker never records a named approval on their behalf. |
| Wallet holder | Sign and submit the Preprod refund transaction. | Tx hash plus `T6.x` evidence file written by the signer. |
