# SEYVIXA TrustOS — Current status

Updated by Abdul. Last update: 30 Nov 2026 (from `development` after PR #107). The plan is `docs/blueprint-v4.4.md` (design) and `docs/guide.md` (who builds what). Decisions are in `docs/DECISIONS.md`. Who works on what is in `docs/prompts/README.md`. If this file disagrees with the Blueprint, the Blueprint wins.

A task is yours only when Abdul assigned it to you. When it is done, stop and report. Do not pick the next task from the guide.

**Keeping this file current:** the PR that finishes a task also updates the rows of this file that the task changes (see "What exists" and "Open work"). It touches only those rows. Abdul merges it.

## Rough progress (Abdul's estimate on 29 Nov, plus or minus 10 points)

About 35% overall. The backend core is the strongest part. No end-to-end flow works yet: the request, quote, agent proposal, owner approval, escrow lock, release and receipt are not connected. The demo recording is on 12 to 13 Dec.

| Area | Done |
|---|---|
| Gateway and API | about 55% |
| Budget | about 70% |
| Cardano escrow | about 65% (prepare routes T7.6 and reconciliation T7.7 built; live salt-saved lock/release and live refund still pending) |
| Midnight | about 20% |
| Receipts and verifier | about 80% (`generateReceipt` T8.1 and `GET /api/receipts/:id/verify` T8.6 built; live Preprod salt-saved E2E receipt still pending DV1 live run) |
| Agents | about 10% |
| Web | about 60% (Screen 2 approval panel T9.2b and Screen 3 settlement/verify wiring T9.3 built on existing API routes + marked mock fixtures; Screen 1 & Screen 2 read-only live wiring still open) |
| Business, README, pitch, demo | about 10% |

## What exists in the repo

| Area | State |
|---|---|
| `apps/api` (Abdul) | Agent credentials, grants, owner session, `POST /api/actions/evaluate` with the policy check, `policy_events`, the immutable action record, and the single-use execution ticket (T1.2c). Evaluate returns an execution ticket for an allowed `PROPOSE_PURCHASE`; BC: an allowed read (supplier search, quote read, file read) stores an APPROVED action and returns a ticket, and execute calls the connectors through the gateway's own client and returns the data once, flagged as untrusted supplier content and never stored (resource shapes `suppliers/search`, `quotes/<supplier id>`, a file path; `payroll.csv` is denied at evaluate and again at execute). Tested against the real connector service in-process; not yet run through the compose stack. Seven routes exist: `/api/auth/login`, `/api/actions/evaluate`, `/api/agents/:id/grants`, `/api/budget/reservations`, `POST /api/procurements`, `GET /api/procurements/:id`, `POST /api/quotes` (owner-scoped, D55). Three unsigned escrow preparation routes exist (T7.6); supplier verification and receipt verification are not built. Execute and approvals exist (T1.3a, T2.3). T1.3b, T2.4 and T1.3c (branch `feat/abdul/T1.3b-real-executors`): with a `chain` option, execute inspects the owner's signed escrow transaction against the stored action before anything changes, stores the transaction id before submitting, and records the result as UNKNOWN until reconciliation sees it confirmed; the owner's retry reconciles, and `reconcileOpenActions` (the start-up sweep) runs from `main.ts` at start-up (BB; skipped with a logged error if the chain provider is down). Tested with a fake chain only: no live submit has run. |
| `packages/shared` (Abdul) | Canonical JSON, SHA-256, zod schemas, reason codes, grant integrity tag, procurement route schemas, and the Procurement Agent output schema (`proposal.ts`, D56). |
| `services/budget` (Abdul) | Budget guard: reserve, commit and release with row locks and idempotency keys (D53). The read helper `getBudget` (T4.3, Prabhath) is not built, so `GET /api/procurements/:id` returns a marked stub for the budget. |
| Database | Blueprint Section 8 tables plus additive columns. Migration `0002` adds `suppliers.payee_address` and makes the action record immutable. |
| `contracts/cardano` (Afnan) | Datum spec, Aiken escrow validator, and a manual lock and release run on Preprod (evidence in `docs/evidence/`). The commitment salt of that run was not saved, so its commitment cannot be re-checked. Refund is not proven. |
| `contracts/midnight` (Afnan) | Toolchain pinned, spike deployed, credential design and the Screen 3 privacy panel lists. Midnight is at spike and design level: nothing is wired to the API. |
| P0 and P1 pack (Abdul, BD) | `apps/api/p0-tests/p0-p1.test.ts`, run by `pnpm test`: P0-1, P0-2, P0-4, P0-5, P0-6 and the P1 tests Abdul owns, 26 tests, all passing on the real routes and a real database. Fakes: the chain (no live submit) and the connector transport (in-process). Not covered here: P0-3 (Prabhath's test, not merged), P0-7 (Divejikan). Results and the checks that each test can fail are in `docs/evidence/p0-p1-results.md`. |
| `services/chain` (Divejikan) | Transaction status (`getTxStatus`), `buildLockTx` (T7.3), `buildReleaseTx` and `buildRefundTx` (T7.4), `inspectSignedTx` and `submitTx` (T7.5), and `reconcileChainTx` (T7.7, P0-6). Three unsigned escrow prepare routes (`POST /api/escrows`, `POST /api/escrows/:id/release`, `POST /api/escrows/:id/refund`, T7.6) exist in `apps/api` and call the builders from stored actions only (never submitting). The API execute path uses the injected chain for inspection, submission and retry reconciliation; startup reconciliation is ready but not wired in `main.ts` (BB). Tests use fake chain inputs only; no live submit has run. Live Preprod proof (salt-saved lock + release, and short-deadline lock + refund) is not yet run. |
| `apps/web` (Shahnas, Divejikan) | Next.js app with three routes (workspace, trust, settlement), stage indicator, persistent labels, Screen 1 request form, quote table and agent feed on mock data, and the CIP-30 wallet helper. Screen 2 `ApprovalPanel` (T9.2b) computes real RFC 8785 SHA-256 over the action, signs the server's canonical approval message via CIP-30 `signMessage`, posts `{action_id, signature, key}` to `POST /api/approvals`, and surfaces real server/wallet error codes across all 5 states. Screen 3 (T9.3) wires escrow prepare (`POST /api/escrows`, `/:id/release`, `/:id/refund`) -> wallet `signTransaction` (signs only, never submits) -> `POST /api/actions/execute`, live `GET /api/receipts/:id/verify`, P0-7 tamper demo, and marked mock fallback fixtures where `GET /api/procurements/:id` does not yet expose stored actions, chain settlements, or receipt IDs. |
| Receipts (Divejikan) | Receipt format v0 and schema, the published receipt-signing public key (`keys/`), the hardened key generator (`tools/keygen`, T8.2b merged), the standalone verifier (`tools/verifier`), the tamper demo script (T8.4), the receipt generator `generateReceipt` (`full` and `verification` views, T8.1) and the owner-scoped verification route `GET /api/receipts/:id/verify` (T8.6). Deterministic tests verify schema compliance, privacy stripping on `verification` view, P0-7 tamper rejection, and `UNVERIFIABLE` on chain API failure. A live Preprod E2E `VERIFIED` receipt still waits on the DV1 salt-saved Preprod lock/release run. |
| `services/agents`, `services/connectors` | Agents: empty. Connectors (T1.4): a small internal service with supplier search, quote read and file read. Every call needs the gateway credential; a call without it gets 401. In `docker-compose.yml` on `internal_net` only, no published port (the compose service is not yet run end to end). The gateway client is `apps/api/src/connector-client.ts`; BC wires it into execute (`main.ts` builds the client from the gateway credential), so read actions now call these three operations. |
| Prompt for the Procurement Agent | Template for Prabhath in `docs/prompts/prabhath/procurement-agent-prompt-template.md` (T4.1c, D56). |

## Open work

| Owner | Open |
|---|---|
| Abdul | T1.5 (the audit log and `decision_log` exist; the BE report lists what the guide row still needs), I2. T2.2 wallet registration is a library plus `tools/register-wallet.mjs`, with no HTTP route (option A). `getBudget` hookup (needs Prabhath's T4.3), the real Lace registration signature fixture (manual, B5), the live Preprod run. DECISIONS entries drafted in the BE pull request wait for Abdul's numbers and approval. |
| Afnan | None assigned yet. Drafts for Abdul to review: T5.4, T6.5, T6.6. |
| Divejikan | None assigned yet. T7.4, T7.5 and T8.3d are merged. Later, for Abdul to assign: T7.6, T7.7, T8.1, T8.6. |
| Prabhath | T0.4b seed script (no PR yet, so `pnpm seed` does not exist), then T4.2, then T4.3. Later: T3.1, T3.3, T3.4 (uses the prompt template). |
| Shahnas | T10.2 interview notes. Later: Screens 2 and 3 on mock data. |

## Known gaps and risks

- **Seeded suppliers cannot yet be used for an action:** `suppliers.payee_address` is empty until the seed script sets it.
- **Server start-up (BB):** `apps/api/src/main.ts` (`pnpm --filter @seyvixa/api start`, or the `api` compose service) wires the pooled transaction, budget guard, chain port, escrow settings and the start-up reconciliation, and refuses a missing or placeholder value. `getBudget` is still the marked stub (Prabhath's T4.3 has not merged). Not run against a seeded database (`pnpm seed` does not exist) and not run against live Preprod. Env names are in `.env.example`.
- **Second public place for the receipt-key fingerprint** (slide, video or submission document) is not done. Only the README has it (Blueprint 6.8).
- **The private receipt key** must reach the server `.env` through a channel Abdul decides (D40 has a blank for it). Never chat or git.
- **Verifier evidence:** a real Preprod run exists (2 of 3 chain checks pass) and a real wallet signature is stored (T8.3d), but Check 4 still needs a new lock with the salt saved, so there is no end-to-end `VERIFIED` result.
- **Eligibility status** for the Procurement Agent has no source yet: the connectors (T1.4) do not return one and Midnight is not wired (D56), so it will be `unknown`.
- **Gateway checks left open (BC, BD):** the signed escrow transaction inspection does not pin the fee (outputs, script, signer and expiry are checked); Abdul has not decided whether to pin it. In `execute.ts` the owner-grant lock (`SELECT 1 ... FOR UPDATE`) covers the owner's grant rows, not the enforced grant row, so a very small race with a concurrent revoke remains; the enforced-grant check after the ALLOW is the backstop. The connector response has no size cap. The expired-grant and tampered-grant variants of the "grant must belong to the procurement owner" check have no test of their own.
- **Review:** security-critical paths (`tools/verifier`, `keys/`, `tools/keygen`, `apps/api`, `contracts/cardano`, escrow and receipt code) need a review by someone other than the author (D42). Several recent PRs were merged without a recorded second review. Branch protection is not set yet, so this is enforced by hand.
- **Node:** the repo pins 26.13.1. Local runs use 24.x. The full `apps/api` suite (294 + 4 tests) passed 4 times in a row on 26.13.1 (Docker image built from the repo `Dockerfile`) and on 24.19.0. Other packages were not run on 26.13.1.
- **Flaky tests:** an earlier note recorded a few full `apps/api` runs where several files failed for 2 to 3 seconds with no database errors. That did not repeat in 10 later runs (Node 24 and 26) and its cause is still unknown. Separately, BB found a real hazard: a test that commits rows (the pooled-transaction and wallet-script tests) makes other files' "writes nothing" row counts fail when files run in parallel. Those two tests now live in `apps/api/committed-tests/` and run after the parallel phase, one at a time. Any new test that commits rows must go there.

## What is not built and must stay out

No new modules, agents, screens, networks or endpoints beyond the Blueprint. Test networks only, no real money, never commit keys or secrets.
