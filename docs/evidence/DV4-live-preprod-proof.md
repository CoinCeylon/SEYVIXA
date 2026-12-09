# DV4 — Preprod readiness, expiry fix and outstanding live proof

Task: DV4. Blueprint Sections 6.2, 6.5, 6.7, 6.8 and 11.
Recorded: 30 November 2026, 18:48 Asia/Colombo (13:18 UTC).
Final affected-suite validation after updating the base: 18:53 Asia/Colombo (13:23 UTC).

**Status: incomplete.** No DV4 lock, release, refund, receipt verification or live interrupted-execution run was performed. Abdul's explicit live-run sign-off and wallet registration confirmation have been requested but have not been received. Automated tests and a read-only chain lookup are not substitutes for these runs.

Buyer-controlled prototype escrow on Cardano Preprod. Test ADA has no monetary value. The LKR budget is simulated and is not converted to test ADA.

## Environment and secure readiness checks

- Installed Node.js 26.13.1 locally under the git-ignored `.env.dv4-tools/` directory. The Windows x64 archive SHA-256 matched the official Node.js `SHASUMS256.txt`: `e2edda75bfb089654705cf65a13b58933bfd5f57148e8ebda916f58a2474f1f7`.
- Restored pnpm 12.23.0 and dependencies with `pnpm install --force --frozen-lockfile --ignore-scripts`. No dependency pins or lockfile changed. An initial install left incomplete cached packages; the forced reinstall restored them.
- Located the existing Docker Desktop installation, started it in the background, and verified Docker Engine 29.7.2 and Compose v5.3.1. Created only this project's database container; unrelated containers were not changed.
- Replaced missing or placeholder local gateway settings with generated credentials and documented non-secret defaults in the ignored `.env`. Existing Blockfrost and receipt-signing keys were retained. No configuration values containing secrets were printed.
- `loadApiConfig(process.env)` passes; the network is Preprod. The local receipt private key derives the published public fingerprint `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`.
- The configured database target is loopback. It was initially unreachable (`ECONNREFUSED`). After starting the new database container, both migrations applied and `pnpm seed` created 1 owner, 2 agents, 2 grants, 3 suppliers, 1 procurement and 3 quotes.
- The local demo owner's address, public key and payment key hash are all absent. No wallet was registered or overwritten.
- All 3 seeded suppliers have no payee address. Their addresses were not invented or copied from unrelated runs.
- Gateway startup against this local seeded database succeeded: `startup_reconcile` reported `checked: 0, decided: 0`; the API listened on `127.0.0.1:4000`. The smoke-test process was stopped afterward. This does not prove recovery of an interrupted transaction.

## Confirmed gateway bug and fix

Layer: gateway, `apps/api/src/chain-actions.ts`, `inspectForTransition`.

Before the fix, the TTL guard rejected missing or excessively distant expiry but accepted an already elapsed expiry. The regression test failed with:

```text
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
actual: undefined
expected: 'TX_MISMATCH'
```

The test uses real transaction builders, a throwaway test wallet and PostgreSQL; only the chain edge is fake. No test transaction was submitted to Preprod. The fix rejects non-finite expiry, expiry at or before the execution time, and expiry beyond the existing one-hour maximum, before changing the action or consuming approval.

The regression now passes. It checks that refused attempts submit nothing, leave the action `APPROVED`, retain the unused approval, create no chain row, and still allow the original valid transaction with the same ticket. The existing release/refund exclusion test now builds its release at its actual execution time rather than using a transaction eight days old. `execute.ts`, the validator and verifier were not edited.

Note for Abdul: review this gateway fix under D42 before merging. It prevents stale wallet transactions from entering the execution/reconciliation path; it does not establish live P0-6 recovery.

## Automated verification

Commands below used Node 26.13.1 and pnpm 12.23.0. API and budget final runs used the separate, migrated, unseeded local database `seyvixa_dv4_tests`, with `DATABASE_URL` overridden privately in the process environment. The seeded demo database was preserved.

The branch was updated to development `430e5a2` (including BC2, BC3 and BD) before final validation. API counts therefore include the newly merged tests: 320 parallel tests and 30 serial tests. API, shared, verifier, web and all typechecks were rerun after updating the base. The code fix itself is unchanged from the first review.

For subsequent local commands, activate the ignored tooling in PowerShell with `. ./.env.dv4-tools/Activate.ps1`. This affects only that shell; it does not change the machine-wide Node installation. Logs, credentials, downloaded tools and private receipts stay ignored.

| Command | Observed result |
|---|---|
| `pnpm --filter @seyvixa/api test` | 320/320 parallel-phase tests and 30/30 serial P0/P1 and committed tests pass |
| `pnpm --filter @seyvixa/chain test` | 38/38 pass, including the configured read-only live Preprod status test |
| `pnpm --filter @seyvixa/budget test` | 19/19 pass |
| `pnpm --filter @seyvixa/shared test` | 63/63 pass |
| `pnpm --filter @seyvixa/connectors test` | 7 pass, 1 skipped because Windows symlink permission is unavailable |
| `pnpm --filter @seyvixa/verifier test` | 21/21 pass; deterministic fixtures, not a DV4 live receipt |
| `pnpm --filter @seyvixa/web test` | 93/93 pass |
| `pnpm -r --if-present typecheck` | All six configured workspace typecheck scripts pass |
| Additional keygen, receipt-schema and Cardano evidence tests | 21 pass in the combined additional test run |
| Midnight eligibility test files | Both fail to load: `ERR_MODULE_NOT_FOUND` for `contracts/midnight/eligibility/managed/contract/index.js`; generated contract and nested dependencies are absent |

Initial failures were retained in ignored local logs: the sandboxed chain run reported `api_unreachable` (37 pass, 1 fail), then passed with network access; the initial API run against seeded data failed existing global row-count assumptions, and the new expiry guard exposed the eight-day-old release fixture. Final API results above come from the isolated database after correcting that fixture. No test was weakened to conceal a failure.

The Midnight failures concern generated build prerequisites outside DV4. They were not relabelled as passing, and no contract was changed. Keygen tests use disposable test keys, never the published receipt key.

## Read-only Preprod observation

The existing configured transaction-status test queried public transaction
[`7aa45f2edcc9e1052c34e434b69b4286e047e273f965bce2a674a4a70b654d9a`](https://preprod.cardanoscan.io/transaction/7aa45f2edcc9e1052c34e434b69b4286e047e273f965bce2a674a4a70b654d9a).
Observed output:

```text
{"status":"confirmed","confirmations":18840,"blockHeight":5454913}
```

A random transaction hash returned `{"status":"not_found"}`. This proves read access and status handling only; the existing transaction is not a DV4 action or proof of a gateway submission.

## Live-run record

| Required run | Action ID | Transaction ID / explorer link | Time | Result |
|---|---|---|---|---|
| Escrow A lock with persisted salt | Not created | None | Not run | Pending sign-off, registered wallet and approved supplier address |
| Escrow A release | Not created | None | Not run | Depends on confirmed A lock |
| Escrow B lock with short deadline | Not created | None | Not run | Also requires resolution of the fixed seven-day deadline |
| Escrow B refund after deadline | Not created | None | Not run | Depends on confirmed B lock and elapsed deadline |
| Interrupted execute and restart/retry | Not created | None | Not run | No submitted action or chain rows to inspect |

No commitment salt was created for a DV4 live action. Test salts stayed in test state and are not included here.

## Six-check standalone verifier

No live receipt exists for this run. The CLI was not invoked on a fabricated or unrelated receipt. There is no DV4 verifier verdict or six-check output to quote.

| Check | DV4 result |
|---|---|
| 1 — Trusted key, schema and receipt signature | Not run; key fingerprint readiness check only |
| 2 — Owner approval and action hash | Not run; no live owner approval |
| 3 — Lock transaction and inline datum | Not run; no DV4 lock |
| 4 — Action commitment | Not run; no DV4 lock or persisted live salt |
| 5 — Settlement | Not run; no DV4 release |
| 6 — Midnight eligibility reference | Not run; no live receipt. Independent Midnight proof verification remains unimplemented; issuer is simulated |

When a real release receipt exists, run the unchanged CLI with the receipt kept in an ignored private location and the published fingerprint:

```text
node --env-file=.env tools/verifier/src/cli.ts --receipt <private-local-receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba
```

## What was not run

- Owner wallet registration or replacement, wallet approval or transaction signing, faucet funding, or any DV4 chain submission.
- Salt-saved live lock/release, separate short-deadline lock/refund, or live P0-6 interruption and recovery.
- Generation and six-check verification of a DV4 live receipt; no `VERIFIED` result is claimed.
- A new validator build, Midnight compilation/deployment, or changes to contracts, verifier, execution endpoint, schemas, networks or endpoints.
- Independent human security review and live-run completion remain outstanding.

## Notes requiring Abdul's resolution before live execution

1. Confirm explicit sign-off and the registered demo wallet on the intended database; the new local database is not evidence about the shared database. Have its owner available for Lace signatures. Never run registration on their behalf or request wallet secrets.
2. Supply the intended supplier payee address through the existing stored supplier record. The seed does not populate it.
3. D45 and `REFUND_DEADLINE_OFFSET_MS` fix refund deadlines at seven days. DV4 requires a short-deadline escrow. Resolve the server-side test deadline with Abdul/Afnan before creating B; do not accept caller-supplied deadlines, change clocks, or edit an immutable action.
4. `pnpm seed` intentionally resets seeded rows under `SEED_SPEC` and currently clears seeded wallet fields. Do not rerun it on an already registered shared owner. Only the newly created local database was seeded in this session.
5. The execute transition stores the transaction ID and escrow reference, not signed CBOR. Startup reconciles by that ID; identical resubmission requires the owner's original signed transaction on retry. DV4's wording about a stored signed transaction must not be treated as implemented CBOR persistence or a reason to add a table/column.
6. Existing T6.4/T6.5 and T8.3d evidence is historical context, not the missing DV4 gateway proof. Do not reuse its transactions or lost salt to claim completion.

---

## Addendum — Dependency & Test Re-Audit (2026-12-09)

Re-audited on `origin/development` (`3a1be63`) on 2026-12-09:
- **Automated suites:**
  - `pnpm --filter @seyvixa/chain test`: **38 / 38 pass** (including live read-only Blockfrost Preprod transaction lookup)
  - `pnpm --filter @seyvixa/verifier test`: **21 / 21 pass** (deterministic fixtures; no live DV4 receipt yet)
  - `pnpm --filter @seyvixa/api test` (clean migrated PostgreSQL DB `0001`–`0007`): **402 / 402 pass** (`372/372` unit/integration + `30/30` P0 & committed tests)
- **Live seeded `seyvixa` DB audit:**
  - `users`: Demo Hotel Owner (`10000000-0000-4000-8000-000000000001`) still has `owner_address = NULL`, `payment_pubkey = NULL`, `payment_key_hash = NULL`.
  - `suppliers`: All 3 seeded suppliers (`Supplier A`, `Supplier B`, `Supplier C`) still have `payee_address = NULL`.
- **Status:** Still **blocked on external human/Abdul prerequisites** (Abdul's explicit live-run sign-off, Lace wallet registration via `tools/register-wallet.mjs`, approved supplier Preprod `payee_address` values, and D45 short-deadline refund resolution). Zero DV4 live Preprod transactions or receipts were fabricated or run without authorization.
