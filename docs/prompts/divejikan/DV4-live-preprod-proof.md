# DV4 — Live Preprod proof: lock, release, refund, a real VERIFIED receipt and P0-6 on a real chain

**Status: DRAFT. Not assigned until Abdul tells you.** Plan first. No code before Abdul approves your plan. This bundle mostly produces evidence and small fixes. If it needs a change in `apps/api`, `contracts/cardano`, `tools/verifier` or escrow code, that change is its own commit and Abdul reviews it (D42).

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md`, this card and `docs/evidence/DV1-escrow-api-reconciliation.md`. Fresh session. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at High).
- **Buddy:** Afnan (validator behaviour, refund deadline), Abdul (server, registration signature).
- **Target:** lock and release 6 Dec, refund 7 Dec, receipt and P0-6 8 Dec.

## Needs first

- Abdul's BB server merged (PR #99, merged) and a seeded database (`pnpm seed`, Prabhath T0.4b, merged).
- The demo owner's wallet registered (T2.2). Abdul does this once with `tools/register-wallet.mjs`, signing in Lace on Preprod. Ask Abdul. Do not register a wallet yourself on the shared database.
- A funded Preprod test wallet (test ADA from the faucet) and a Blockfrost Preprod project id in your own `.env`. Never commit either.

## Tasks in this bundle

| ID | Task | Acceptance criteria |
|---|---|---|
| DV1 live part | On Preprod: run the real flow through the gateway (evaluate, approve, prepare, sign in the wallet, execute) for a lock with the commitment salt saved, then a release. Skip the second escrow with a short refund deadline: Abdul decided on 9 Dec (D71) to keep the seven-day deadline of D45, so no gateway refund can be shown live before the freeze. Record that no live gateway refund exists | The salt is saved, so Check 4 of the verifier can pass. Transaction ids and explorer links are recorded. No live gateway refund is claimed (D71) |
| T8.3d follow-up | Run `tools/verifier` against the receipt of the release. Use the published receipt key fingerprint as the trusted fingerprint | Result `VERIFIED` with all six checks. If any check fails, record which one and why. Do not edit the verifier to make it pass |
| P0-6 on a real chain | Interrupt an execute after the signed transaction is stored (stop the API after submit), restart it, and let the start-up sweep or the owner's retry decide the action | One chain transaction only, no duplicate. The action ends `SUCCEEDED`. Record the transaction id and the two `chain_transactions` rows or the single row |

## Read first

`docs/evidence/T6.4-cardano-testnet.md`, `docs/evidence/T8.3d-preprod-verifier.md`, `docs/evidence/DV1-escrow-api-reconciliation.md` (section 2, what was not run), `README.md` (Docker run section and wallet registration), `.env.example`, `apps/api/src/chain-actions.ts` (how execute and reconciliation behave: the action stays `UNKNOWN` until `CONFIRMATION_DEPTH` confirmations), `tools/verifier`, `contracts/cardano/DATUM_SPEC.md`. Blueprint 6.5, 6.7, 6.8, 11.

## Already decided (do not redo)

- Test networks only. Cardano Preprod. No real money.
- A lock transaction must be valid for at most one hour (`MAX_TX_TTL_MS`). Sign and submit within that time.
- Release and refund run from `PENDING_APPROVAL` for the owner session, with no ticket (D17). The lock needs the owner's wallet signature approval first (T2.3).
- The commitment salt never goes on-chain. Save it where the gateway keeps it (the stored action payload). Do not paste it in chat or in evidence files; record that it was saved and that Check 4 passed.
- Never print or commit a seed phrase, a private key, a Blockfrost key or a signed transaction body. Transaction ids and explorer links are public and may be recorded.
- Say honestly in evidence what was run and what was not. A hash alone is not proof that an event happened.

## Must not do

New endpoints, tables, modules, agents, screens or networks. Editing `contracts/cardano`, `tools/verifier` or `apps/api/src/execute.ts` to get a result. Using mainnet. Reusing the lost salt of the old run. Registering or overwriting a wallet on the shared database.

## Deliverables

- `docs/evidence/DV4-live-preprod-proof.md`: for each run, the action id, transaction ids with explorer links, the time, the verifier output (the six checks), and a section "What was not run".
- If a run fails: the exact error, the layer it came from (gateway, builder, wallet, chain) and a short note for Abdul. A found bug becomes a separate small fix commit with a test.
- `docs/STATUS.md` rows for Cardano escrow, Receipts and "Known gaps" updated with what is now proven.

## Tests

The runs are manual. Any bug fix you make gets an automated test. `pnpm --filter @seyvixa/api test` and `pnpm --filter @seyvixa/chain test` stay green. `tsc` stays clean.

## Definition of done

Evidence file written. STATUS rows updated. Output of `docs/prompts/REVIEW.md` pasted in the PR. Stop and report. Do not start DV5.
