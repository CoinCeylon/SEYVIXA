# BB — Server go-live (start-up wiring and one-time wallet setup)

**Status: READY after Abdul merges PR #77 and says go.** Plan first. No code before Abdul approves the plan.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Tasks in this bundle

| Item | Task | Done when |
|---|---|---|
| B1 | Production transaction helper (pooled `BEGIN`/`COMMIT`/`ROLLBACK`) for `ExecuteTransaction`, tested against two real connections, including two concurrent executes of one ticket (only one wins) | The concurrent test passes every time |
| B2 | `apps/api` start-up (`main.ts`): reads config, builds the pool, runs migrations check, calls `buildApp` with escrow settings, budget guard, `getBudget`, `transaction`, `executors`, session login from `.env`. Env names go into `.env.example` | `pnpm --filter @seyvixa/api start` serves the API from a clean `.env` |
| B3 | `getBudget` hookup: use Prabhath's `services/budget/read.ts` if it has merged. If not, keep the marked stub and say so in the PR | Screen 2 gauge data comes from the real helper, or the stub stays marked |
| B4 | Compose end to end: API, Postgres and connectors; a request from the API container to the connectors works with the gateway credential and a direct call from outside fails | Documented commands in `README.md` run on a fresh clone |
| B5 | One-time wallet setup script (option A: no registration endpoint). A script under `tools/` that issues the registration challenge, takes the signature and COSE key from the Lace helper output (`apps/web/lib/wallet`, T7.2b), calls `registerWallet`, and prints the result | A real Lace Preprod registration signature is stored as a fixture and the registration is tested on it |
| B6 | Run the full `apps/api` suite on Node 26.13.1 and look into the flaky full runs noted in STATUS | Result and cause recorded in `docs/STATUS.md` |

## Read first

`apps/api/src/app.ts`, `execute.ts`, `wallet-registration.ts`, `owner-scope.ts`, `session.ts`; `services/budget/src`; `docker-compose.yml`, `.env.example`; `docs/VERSIONS.md`; `apps/web/lib/wallet` and `tools/verifier/fixtures`. Blueprint 6.1, 6.5 (wallet registration), 9, 13.

## Already decided

- No new endpoint (Blueprint 7). Registration stays a code-only path (option A). B5 is a setup script, not a route. If you think it counts as a new module, stop and ask Abdul.
- Secrets only from `.env`, never committed. Placeholder values (`REPLACE_ME`) must stop start-up.
- One wallet per owner (T2.2). The script must say so and must not overwrite.
- Test networks only.

## Must not do

New endpoints or tables. A conversion between LKR and ADA. Real keys in the repo. Changing execute's three-phase shape (that is BA).

## Tests

B1 concurrent execute; B2 start-up refuses a missing or placeholder value; B5 the Lace fixture registers an owner and a wrong-address signature is refused.

## Definition of done

Fresh clone to running API with documented steps. PR lists every new env name. Update `docs/STATUS.md` (server wiring risk, Node row, flaky tests). Stop and report.
