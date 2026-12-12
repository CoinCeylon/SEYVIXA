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

## 4. Pull requests (2026-12-12). All authored from the `divejikan-yuvarajah` GitHub account, so none of them has a non-author review yet.

| PR | Content | Security-critical? | CI | State | Review it needs |
|---|---|---|---|---|---|
| #285 | 1A structured ledger binding + standalone credential verifier (teammate's, not mine) | yes (Midnight) | green | open | named non-author D42 reviewer. My comments: AI pre-review plus "changes requested" (posted as comments; the author account cannot use "Request changes"). |
| #286 | this tracker + README 48/48 wording | no (docs) | green | open | any teammate. Eligible for self-merge under the merge rule once final. |
| #287 | grant-revocation vs execute two-connection test, STRIDE row fix | yes (`apps/api`) | green | open | non-author D42 reviewer |
| #288 | CI: audit gate, SBOM, Docker build + secret inspection | no (CI only) | green on the runner (audit severities 0/3/14/7, SBOM 314 components, image keys dir = `receipt-signing-public.json`) | **merged by me** (`609094c`) under the merge rule | none further |
| #289 | follow-up to #285: pinned-issuer fail-open, legacy substring never Level 1, refuse legacy flag in production (stacked on #285) | yes | not triggered (base is not `main`) | open | non-author D42 reviewer; merge only after or into #285 |
| #290 | clear 503 for unconfigured `execute` and `budget/reservations` routes | yes (`apps/api`) | running at time of writing | open | non-author D42 reviewer |
| #291 | pnpm overrides: `undici`, `ip-address`, `@fastify/busboy` (24 advisories -> 0) | yes (chain dependency path) | see PR | open | non-author reviewer |
| #292 | 1B: owner's destination-pin work (copied), 8 refund verifier tamper tests, runbook honesty note | yes (escrow, verifier) | see PR | open | non-author D42 reviewer. Conflicts with the owner's local `feat/refund-verifier-path` files if they push them. |

The owner's uncommitted tree on `feat/refund-verifier-path` was only read and copied, never modified.

## 5. Task table

| ID | Task | Status | Evidence / blocker | Owner |
|---|---|---|---|---|
| S0 | Baseline, claim verification, CI audit | DONE-VERIFIED | sections 1 to 3 | this session |
| T0-a | Identify the unrun chain-suite test | DONE-VERIFIED | `LIVE Preprod: known tx is found/confirmed, random hash is not_found` is skipped by the test itself: `no real BLOCKFROST_PROJECT_ID / CHAIN_TEST_KNOWN_TX_ID in env`. Status `NOT-RUN` (credential missing). | this session |
| T0-b | Grant concurrency test 50 times | DONE-VERIFIED | 50 runs, 50 pass, 0 fail (local Node 24.10, Postgres 16) | this session |
| T0-c | `secret-scan` with `.git` under Node 26.13.1 | DONE-VERIFIED | Docker `node:26.13.1-bookworm`, `git clone` + checkout `3a98255`: `Secret scan clean across 679 tracked files`; interview validators and their 20 tests pass; genuine interviews logged: 0 | this session |
| T0-d | Full-count recheck of "absence" claims | DONE-VERIFIED | CI has no docker/audit/sbom step (count 0 before #288); PR #285 diff has no network binding (`grep -c network` over added lines: only an indexer URL and a comment); my earlier "no FOR UPDATE on grants" was wrong, see claim 6 | this session |
| T0-e | Docker build with image inspection | DONE-VERIFIED | image from a clean checkout of `3a98255`: only `.env.example` and `keys/receipt-signing-public.json`; no `.git`, no `docs`; negative check (planted `.env`, `fake.pem`) is detected. Now enforced in CI (#288). | this session |
| T0-f | `pnpm audit` | DONE-VERIFIED | before: 24 advisories (7 high, 14 moderate, 3 low, 0 critical), all transitive via `@meshsdk/core`. After PR #291: 0. | this session |
| T0-g | SBOM | DONE-VERIFIED | `pnpm sbom --sbom-format cyclonedx`: CycloneDX 1.7, 313 components local, 314 on the runner. Generated in CI (#288); the file is not published as an artifact. | this session |
| T0-h | Branch protection | BLOCKED | token has `admin: false` (maintain only), so protection cannot be applied. `.protected` is `false` on both branches, protection API 404, rulesets `[]`. Command block in section 8. | repository admin |
| 1A | Midnight trust model | PARTIAL | #285 (teammate) + #289 (my follow-up). Not done: compiled-contract decoder on the live path, issuer key custody, published registry, audit log, live Preview run (`BLOCKED`: needs `MIDNIGHT_INDEXER_URL`, contract address, proof server, issuer key; none are in this environment). UI stays Level 2 Simulated. | teammate / me |
| 1B | Refund lifecycle + refund verifier path | PARTIAL | #292. The state machine is EMULATED and not wired to the gateway (finding F5). Live refund `BLOCKED — needs funded Preprod wallet + human signature`. | me |
| 1C | Budget audit | PARTIAL (audit done, nothing implemented) | section 7 | me |
| 1D-a | Grant-revocation lock test | DONE-VERIFIED (test only) | #287 | me |
| 1D-b | Escrow unconfigured fail-closed | DONE-VERIFIED | escrow routes already 503 with test; two other routes fixed in #290 | me |
| 1D-c | Success-path load tests, 1,000+ requests | NOT-RUN | not measured. Approvals need a valid wallet-signed approval per request and escrow needs a tx per request; only the existing `scripts/load-benchmark.mjs` (rejection/health paths) exists. No p95/p99 is claimed. | open |
| 1D-d | Deadlock test across all lock paths | NOT-RUN | lock order read, not tested (section 7) | open |
| 1D-e | Dependency audit, SBOM, gitleaks in CI | DONE-VERIFIED | #288 (gitleaks was already in CI) and #291 | me |
| 2A | Six AI module audit | PARTIAL | One static boundary check done on `609094c`: `grep -i` for `llm`, `extractor`, `ai-`, `trust-rag`, `intent-guard`, `action-twin` over `policy.ts`, `execute.ts`, `tickets.ts`, `approvals.ts`, `grants.ts` returned no matches, so none of the authorization files imports an AI module. That shows no import path, not that no data flows (a route could pass AI output as a parameter). Input validation, output reliability, injection resistance per module: NOT-RUN. | open |
| 2B | Innovation specs | SPEC-ONLY | `SEYVIXA-INNOVATION-SPECS.md` | me |
| 2C | Adversarial scenario extension | NOT-RUN | plan in the specs file; the existing 25/15/8 suites pass | open |
| 3 | Human-gated runbooks | PARTIAL | branch-protection block (section 8), review matrix (section 9); interview kit, pen-test scope, KMS/OIDC analysis: NOT-RUN | open |
| 4 | Final re-run, demo script | PARTIAL | Node 26 baseline done for `3a98255` (section 2). Existing `scripts/demo-preflight.mjs` run in a clean checkout of `609094c` (no `.env`, no services running): **`DEMO PRE-FLIGHT: NOT READY`**. Passing: receipt fingerprint, `.dockerignore`, SME evidence guard. Failing: `DATABASE_URL`, demo owner login, `BLOCKFROST_PROJECT_ID`, `RECEIPT_SIGNING_PRIVATE_KEY` not set; gateway (4000) and web (3000) not running. So every live-Preprod step of the demo is `BLOCKED` in this environment, and no demo run was performed. A new storyboard script was not written. | open |

## 6. Human-only items

| Person | Action | Runbook | Record completion by |
|---|---|---|---|
| Repository admin | Apply branch protection to `main` and `development` | section 8 | rerun `gh api repos/CoinCeylon/SEYVIXA/branches/main --jq .protected` and paste the result here |
| Named non-author reviewer(s) | D42 review of #285, #287, #289, #290, #291, #292 and of the self-merged #265, #267-#271 | `docs/runbooks/d42-review-packets.md` | a GitHub review by that person; this file never records a named approval on their behalf |
| Wallet holder with funded Preprod wallet | sign and submit the refund tx, record the real hash | `docs/runbooks/cardano-live-refund-runbook.md` | evidence file written by the signer |
| Whoever holds Midnight Preview credentials | issue, prove, verify with the real issuer | none yet (blocked on #285 follow-ups) | evidence file with redacted output |
| SME interview team | run genuine interviews I1-I3 | `docs/evidence/sme-interview-guide.md` | `docs/evidence/interview-log.md`; genuine count stays 0 until then |

## 7. Audit findings

Severity here is my own judgement. "Remediation" says what exists in a PR, not whether it is merged.

| ID | Finding | Severity | Remediation |
|---|---|---|---|
| F1 | 24 transitive dependency advisories (7 high), `undici@5.29.0`, `ip-address@9.0.5`, `@fastify/busboy@2.1.1` via `@meshsdk/core` | high | #291 (overrides), audit gate in CI #288 (merged) |
| F2 | PR #285: pinned issuer ref + missing ledger field passed (fail-open) | high (latent: the pin is not wired on the API path at all) | #289, failing-first test |
| F3 | Legacy substring scan could produce the Level 1 label and was allowed in production | high | #289 |
| F4 | `execute` and `budget/reservations` answered a generic 500 when unconfigured | low | #290 |
| F5 | `refund-lifecycle.ts` is only imported by tests; it is a model, not the live refund path | medium (honesty: docs must not call it live) | recorded in #292; not wired |
| F6 | Refund amount is not bounded by validator (`pays_recipient` > 0) or verifier; release is bounded (`>= locked_amount`) | medium (design; refund is buyer-signed) | recorded in #292; needs a Blueprint decision |
| F7 | Committed tests leave rows behind (24 procurements, 17 agents after one run); src tests then fail on row-count assertions if run after them on the same database | low (CI order hides it) | not fixed; my #287 test leaves 0 rows (probe database) |
| F8 | No row-lock gap on grants (brief claim refuted), but no cross-path deadlock test | low | #287 for grants vs execute; cross-path test NOT-RUN |

### 1C budget audit (read-only, 2026-12-12, commit `609094c`)
- Floating-point on money: searched `services/budget/src` for `parseFloat`, `Number(`, `toFixed`, `Math.round`, `parseInt` (full counts: 0 matches in `guard.ts`, `ledger.ts`, `read.ts`, `rate-provider.ts`). `numeric(14,2)` columns plus `::text` casts and `toCents` (BigInt) in `execute.ts`. Float use exists only in `quote-shield.ts:476` (display string) and the TrustArena harness scripts, not in budget enforcement.
- LKR-only has no FX dependency: the only importers of `rate-provider` are `services/budget/src/index.ts` (re-export) and itself. `apps/api` imports only `getBudget`, `createGetBudget`, `createBudgetGuard`, `createInternalBudgetLedger` and types from `@seyvixa/budget`. No code path in `apps/api` calls `convertMoney` or `authorizeSpendWithRate`. So the FX provider is a library that nothing in the gateway calls yet (CONFIRMED by call graph; it is not proof against future wiring).
- Atomic reserve and idempotency: `guard.ts` locks the `procurements` row `FOR UPDATE` and reservation rows `FOR UPDATE`; unique idempotency keys; budget suite 34/34 pass.
- Event history: `budget_ledger_entries` (append-only per `ledger.ts`/migration 0007) and `budget_release_outbox` exist.
- Gap (CONFIRMED): no owner-level monthly budget or per-transaction limit. Limits are per procurement (`total_budget_lkr`, `approval_threshold_lkr`) and per agent grant (`spend_limit`). Provenance, timestamp and staleness fields for FX figures exist only inside the unused rate provider.
- Not implemented, on purpose: an owner-limits feature needs a new table and a way to configure it. `CLAUDE.md` forbids new endpoints outside the Blueprint Section 7 set, so configuring it would need either a Blueprint change or a seed-only path. That is a decision for the owner, recorded here instead of guessed. Spec is in `SEYVIXA-INNOVATION-SPECS.md` section 6 (budget extension).

### Lock order (read, not tested)
`execute`: `actions` -> `agent_grants` -> `approvals` -> `budget_reservations` -> (settlement) `actions` of the procurement. Agent revoke: `agents` -> `agent_grants`. Budget guard: `procurements` -> `budget_reservations`. Refund/release race guard: `actions` of the procurement. No cycle found by reading; no test across all paths.

## 8. Branch protection command block (not run; token lacks admin)

An admin runs this. It requires one approving review, the `integrity-and-tests` check, no force-push, no deletion, and `enforce_admins: false` as authorised.

```bash
for b in main development; do
gh api -X PUT repos/CoinCeylon/SEYVIXA/branches/$b/protection --input - <<'JSON'
{
  "required_status_checks": { "strict": true, "contexts": ["integrity-and-tests"] },
  "enforce_admins": false,
  "required_pull_request_reviews": { "required_approving_review_count": 1, "dismiss_stale_reviews": true },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
done
```
Verify afterwards: `gh api repos/CoinCeylon/SEYVIXA/branches/main --jq .protected` should print `true`. Note GitHub does not let a PR author approve their own PR, which is the point. With a single shared account authoring everything, an approver must be a second account.

## 9. D42 review matrix

| Area | Commits / PRs | Reviewer |
|---|---|---|
| Self-merged earlier work | #265, #267, #268, #269, #270, #271 (all author = merger = `divejikan-yuvarajah`, 0 reviews) | assigned in `docs/runbooks/d42-review-packets.md` Packet C (Afnan for WS1/WS2, Abdul for WS4/D85); status in that file is `PENDING NAMED-HUMAN SIGN-OFF`. I did not verify any sign-off. |
| Midnight verification | #285, #289 | unassigned |
| Grants / execute concurrency | #287, #290 | unassigned |
| Dependencies on the chain path | #291 | unassigned |
| Escrow / refund / verifier | #292 | unassigned |
| Earlier recorded sign-off | `3a98255` records "AR1 Packet A non-author review sign-off (Afnan)" in `docs/runbooks/d42-review-packets.md`; I did not verify it and do not extend it to anything else | n/a |

## 10. Corrections to my earlier reports
- "Branch protection: unprotected" was stated as fact in my first summary. It is `UNVERIFIABLE` (404 plus `.protected: false`, no admin visibility).
- "No `FOR UPDATE` on grants" was wrong; `execute.ts:182` has it. I had truncated a `grep` with `head`.
- "Network binding: not found in #285's diff" re-checked with a full count: confirmed.
- First baseline ran under Node 24.10; the Node 26.13.1 rerun (section 2, run B) matches.

## 11. Decisions I made (no one approved these)
- Audit gate is `--audit-level=critical` only, so CI does not fail on today's tree; after #291 all severities are 0 and the gate can be tightened.
- Legacy substring match returns Level 2 rather than failing outright, to stay useful for the demo without earning a Level 1 label.
- Owner monthly and per-transaction limits left as spec only (conflicts with the no-new-endpoint rule).
- Cross-path deadlock test, success-path load tests, AI module audit and adversarial extension were not started in this run.
