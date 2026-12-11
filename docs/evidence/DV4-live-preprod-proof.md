# DV4 — Live Cardano Preprod Lock, Release, VERIFIED Receipt & P0-6 Recovery Proof

Task: DV4. Blueprint Sections 6.2, 6.5, 6.7, 6.8 and 11.
Initial readiness recorded: 30 November 2026, 18:48 Asia/Colombo (13:18 UTC).
Live Cardano Preprod completion recorded: 10–11 December 2026 (23:17–00:25 UTC / 04:47–05:55 Asia/Colombo).

**Status: complete for Run A (lock, release, six-check `VERIFIED` receipt) and Run B (live P0-6 interrupted execute & `startup_reconcile` recovery); gateway refund intentionally not run per D45/D71.**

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

## Live-run record (10–11 December 2026, Cardano Preprod)

Owner Lace Preprod wallet registered via `tools/register-wallet.mjs` (`owner_id`: `10000000-0000-4000-8000-000000000001`, `owner_address`: `addr_test1qzq65rw6r8yj4cjxxzj4ruust5d42uyn9whlqxlxkaerjl8nmw68xx0kdgp4692zg9t8ly2s8kl3645srqqa8xum3pas8njewh`, `payment_key_hash`: `81aa0dda19c92ae24630a551f3905d1b5570932baff01be6b772397c`, Preprod network ID `0`). Supplier A `payee_address`: `addr_test1qqncxl2l8pq7xu79zrsznhmmc57ppzldw05l604dxkl8j78ykvm8c98628g6k3wwezr69ktdnqhzs6cfvjehwct2uc3q7mx4at`. Plutus V3 validator address: `addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0`. Escrow amount: `5.000000 tADA` (test ADA only; simulated LKR budget `LKR 70,000.00` is not converted).

| Required run | Procurement / Action ID | Transaction ID / explorer link | Block / UTC time | Result |
|---|---|---|---|---|
| **Run A — Escrow lock** (persisted salt) | Procurement `40000000-0000-4000-8000-000000000001` / Action `534cba7c-7d9b-4057-a13a-d79038bc75c4` | [`39ca871de9e009a17ed4ccd15ecb1c5539a25c33b0cf8aae86745e7ce382c48a`](https://preprod.cardanoscan.io/transaction/39ca871de9e009a17ed4ccd15ecb1c5539a25c33b0cf8aae86745e7ce382c48a) (UTxO `#0`) | Block `5514389` / `2026-12-10T23:17:13Z` (reconciled `23:19:09Z`) | `SUCCEEDED` / `CONFIRMED` (`5.000000 tADA` locked at validator; commitment salt persisted in `actions.commitment_salt` and never printed or committed) |
| **Run A — Escrow release** | Procurement `40000000-0000-4000-8000-000000000001` / Action `f61e8f2a-816f-42a7-9069-c36d0a5d3340` | [`fe1d7ee8721c8cff3b91b11846081ac331dba1bb0be0f080abc5dcf07ffe014c`](https://preprod.cardanoscan.io/transaction/fe1d7ee8721c8cff3b91b11846081ac331dba1bb0be0f080abc5dcf07ffe014c) | Block `5514445` / `2026-12-10T23:37:17Z` (reconciled `23:40:53Z`) | `SUCCEEDED` / `CONFIRMED` (paid Supplier A; settlement hook generated signed receipt `49a54392-7039-4537-a137-eb6f20675a57`) |
| **Escrow B — Refund after deadline** | Not created | None | Not run | **Not run per D45 / D71** (refund deadline fixed at 7 days; only historical manual-script Escrow B from 2 Dec / T6.5 exists) |
| **Run B (initial attempt)** | Procurement `5c11cbe0-4bf9-4af1-86eb-da2f8b6c7890` / Action `39e2e963-7f98-4c90-b99f-68a71a152ec3` | `58599d45fc84b4cd1a0deb107b88528b9083f060cb8a39ca9d152e0d439a142f` (not broadcast; `404` on Blockfrost) | `2026-12-10T23:55:00Z` | Transient submit error (`EXECUTOR_RESULT_UNKNOWN`); `startup_reconcile` checked `1`, decided `0` — kept `UNKNOWN` cleanly until reconcile window elapses |
| **Run B2 — Live P0-6 interrupted execute & restart recovery** | Procurement `96a1ab78-e3f7-4d0d-bcd0-ffa6310d9298` / Action `7b3927aa-d475-4fbc-b7f9-3e5e87bfd235` | [`7b04a37e96aac67867c7dff549575060ae670989123290ee8999c39e4d4b4917`](https://preprod.cardanoscan.io/transaction/7b04a37e96aac67867c7dff549575060ae670989123290ee8999c39e4d4b4917) (UTxO `#0`) | Block `5514552` / `2026-12-11T00:20:30Z` (reconciled `00:22:19Z`) | **PASS:** Gateway API killed immediately after submit while action was `UNKNOWN` (`AWAITING_CONFIRMATION`) and `chain_transactions` row `c9b23365-9c89-47de-b42e-09a0541bc5f8` was `SUBMITTED`. After 5 Preprod confirmations (`5514556`), restarting Gateway API ran `startup_reconcile` (`checked: 2, decided: 1`), transitioning `7b3927aa-...` `UNKNOWN` → `SUCCEEDED` and `c9b23365-...` `SUBMITTED` → `CONFIRMED` with **exact 1 `chain_transactions` row** and zero duplicate submissions |

Commitment salts for Run A and Run B2 remain strictly in PostgreSQL `actions.commitment_salt` and are never printed or committed.

### Live `chain_transactions` evidence (post-restart PostgreSQL snapshot)

| `chain_transactions.id` | `kind` | `tx_hash` | `escrow_utxo_ref` | `status` |
|---|---|---|---|---|
| `a44f0ee2-1f13-4cd4-8031-384655d21b3a` | `ESCROW_LOCK` | `39ca871de9e009a17ed4ccd15ecb1c5539a25c33b0cf8aae86745e7ce382c48a` | `39ca871de9e009a17ed4ccd15ecb1c5539a25c33b0cf8aae86745e7ce382c48a#0` | `CONFIRMED` |
| `876284f2-701f-421a-87de-a73c49638cfd` | `ESCROW_RELEASE` | `fe1d7ee8721c8cff3b91b11846081ac331dba1bb0be0f080abc5dcf07ffe014c` | `39ca871de9e009a17ed4ccd15ecb1c5539a25c33b0cf8aae86745e7ce382c48a#0` | `CONFIRMED` |
| `c9b23365-9c89-47de-b42e-09a0541bc5f8` | `ESCROW_LOCK` | `7b04a37e96aac67867c7dff549575060ae670989123290ee8999c39e4d4b4917` | `7b04a37e96aac67867c7dff549575060ae670989123290ee8999c39e4d4b4917#0` | `CONFIRMED` |

## Six-check standalone verifier (unchanged CLI, Run A receipt `49a54392-7039-4537-a137-eb6f20675a57`)

The downloadable privacy-minimised `verification`-view receipt JSON was saved to an ignored private local scratch path outside git and verified with the **unchanged** standalone verifier CLI:

```text
node --env-file=.env tools/verifier/src/cli.ts --receipt <private-local-receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba
```

Observed verdict: **`VERIFIED`** (exit code `0`, all 6 checks `[PASS]`):

| Check | DV4 live result |
|---|---|
| 1 — Trusted key, schema and receipt signature | **[PASS]** Receipt conforms to `receipt.v0` schema, Ed25519 signature valid, key fingerprint matches `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba` |
| 2 — Owner approval and action hash | **[PASS]** Owner CIP-30 `COSE_Sign1` signature verified against registered Preprod address and exact `action_hash` (`53bcfc8bcbee39a17fb6ab43448010fabae3a657def463d5335ab95ddbe7a1f4`) |
| 3 — Lock transaction and inline datum | **[PASS]** On-chain Preprod tx `39ca871de9e009a17ed4ccd15ecb1c5539a25c33b0cf8aae86745e7ce382c48a#0` confirmed at validator with valid inline datum and `5.000000 tADA` |
| 4 — Action commitment | **[PASS]** `SHA-256("seyvixa-commit-v1" \|\| action_hash \|\| salt)` matches the on-chain inline datum `action_commitment` (`9f67eab8d4165da32cc2c72db34bbab2f09966e62d6d5216fe572a7c3ccd3e43`) |
| 5 — Settlement | **[PASS]** On-chain Preprod release tx `fe1d7ee8721c8cff3b91b11846081ac331dba1bb0be0f080abc5dcf07ffe014c` confirmed spending the lock UTxO and paying Supplier A |
| 6 — Midnight eligibility reference | **[PASS] (honest limitation preserved)** Verifier output explicitly notes: *"Midnight verification rests on SEYVIXA's signature (independent Midnight proof check is not implemented; issuer is simulated)."* |

## Live DV4 bugs fixed during execution (commit `345974e`, D83)

1. **`POST /api/actions/evaluate` (`APPROVAL_REQUIRED`) missing server `nonce` & `expiry`:** Screen 2 (`ApprovalPanel.tsx`) fell back to mock `action.json`'s `nonce`/`expiry`, causing `POST /api/approvals` to reject live Lace `signData` with `INVALID_SIGNATURE`. Fixed additively in `packages/shared/src/gateway.ts`, `apps/api/src/app.ts`, `apps/web/lib/dv3-flows.ts`, and `apps/web/app/components/ApprovalPanel.tsx` (`approval_nonce`, `approval_expires_at`; `commitment_salt` remains strictly server-only). Regression test added in `apps/api/src/actions.test.ts`.
2. **CIP-30 `signTransaction` `partialSign: false` on Plutus V3 script spends:** Lace rejects `partialSign: false` when signing `ESCROW_RELEASE` / `ESCROW_REFUND` script spends. Fixed in `apps/web/lib/dv3-flows.ts` (`partialSign: input.kind !== 'lock'`). Regression test added in `apps/web/lib/dv3-flows.test.ts`.
3. **Screen 3 dark-mode contrast & auto-fill:** Improved dark-mode contrast and confirmation display in `EscrowLifecycleTracker.tsx` and `CardanoEscrowCard.tsx`.

## Final post-fix automated verification (11 December 2026)

API tests ran against a fresh, migrated (`0001`–`0011`), unseeded temporary PostgreSQL database `seyvixa_dv4_verify` (dropped immediately after; live demo DB untouched).

| Command | Observed result |
|---|---|
| `pnpm --filter @seyvixa/api test` (isolated temp DB `seyvixa_dv4_verify`) | **406/406 parallel + 46/46 serial P0/P1 & committed = 452/452 pass** |
| `pnpm --filter @seyvixa/chain test` | **38/38 pass** (including live Preprod status lookup) |
| `pnpm --filter @seyvixa/web test` | **157/157 pass** |
| `pnpm --filter @seyvixa/verifier test` | **21/21 pass** |
| `pnpm --filter @seyvixa/shared test` | **63/63 pass** |
| `pnpm -r --if-present typecheck` | **All 7 workspace typechecks pass** |

## What was not run

- **Gateway refund (Escrow B):** Intentionally not run per **D45 and D71** (refund deadline stays fixed at 7 days; no short-deadline gateway escrow was created; the only live refund remains the historical manual-script Escrow B from 2 Dec / T6.5).
- **Mainnet or real money:** Never touched; all transactions ran strictly on Cardano Preprod using test ADA (`tADA`).
- **Contract, verifier, or schema weakening:** `contracts/cardano`, `contracts/midnight`, `tools/verifier`, and `receipt.v0` were not modified.
- **Midnight Level 1 live proof:** Remains honestly labelled Level 2 (Simulated) on this gateway instance (`MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` not configured on this host).
- **Independent D42 review:** PR opened unmerged for teammate / Afnan's agent review per D42 and D73.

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
