# Run guide: how to start and use SEYVIXA TrustOS

For the product story, see `docs/USER_FLOW.md`. This file is the hands-on how-to. If it disagrees with `docs/blueprint-v4.4.md`, the Blueprint wins.

Test networks only. No real money. LKR is a simulated budget. Test ADA is not payment for it, and no conversion is ever shown.

This guide is written from the code on `development`. Steps marked "not confirmed" were not run end to end.

## 1. Start the application

Prerequisites: Docker, Node.js 26.13.1 or newer, pnpm 12.23.0. Your `.env` must contain `DEMO_OWNER_LOGIN` and `DEMO_OWNER_PASSWORD`.

1. Start the database: `docker compose up -d db`
2. Apply migrations: `pnpm migrate`. Run `pnpm seed` only if you want demo data. Tests that count rows need an unseeded database.
3. Start the API on port 4000: `pnpm --filter @seyvixa/api start`
4. Start the connectors on port 4100: `pnpm --filter @seyvixa/connectors start`
5. Build and start the web app: `pnpm --filter @seyvixa/web build`, then `pnpm --filter @seyvixa/web start`. Use the production build for demos. Dev mode is slow and can stay on loading skeletons.
6. Open http://localhost:3000

Not confirmed: the exact `--filter` commands above (package names were checked, the commands were not run from this file).

## 2. Read the screen

A progress bar shows six stages. A "You are here" banner has a button to the next screen. The menu has three screens:

| Screen | Path | Stage |
|---|---|---|
| Workspace | `/workspace` | Request |
| Trust | `/trust` | Approval |
| Settlement | `/settlement` | Escrow |

The bar follows the screen you are on. It does not mean earlier steps are complete.

## 3. Sign in first

Every scenario starts here. On `/workspace`, open "Owner sign-in", enter the owner login and password from `.env`, and press Sign in. Without a session you only see sample data, labelled "Sample data (gateway not connected)". Real data shows "Live data from the gateway".

If you sign in before the page has finished loading, the password can end up in the URL. Wait until the page is fully loaded.

## 4. Scenario A: normal purchase

1. **Workspace.** Fill in item, quantity, deadline and budget (simulated LKR). Submit. The page shows your request, the supplier quotes, and a collapsed "Agent activity" list.
2. **Compare quotes.** The "Lowest eligible price" badge shows only when a quote carries an eligibility status. Live quotes do not carry one yet.
3. **Trust.** Check what the agents are allowed to do and the budget. Press "Evaluate ESCROW_LOCK from Quote". The gateway checks the action against policy. Approve with your wallet signature. This gives you an approval ticket. Before you evaluate, the approval panel shows fixture data under the green badge (known issue).
4. **Settlement.** Paste the approval ticket. Press "1. Prepare, Sign & Execute Lock". This locks test ADA in the escrow on Cardano Preprod. The escrow is a buyer-controlled prototype.
5. **Release.** After delivery, press "Evaluate Release Action", then approve and execute (Escrow A, purchase release).
6. **Receipt.** Check the signed receipt on the same screen. Open the recorded transaction on Cardanoscan.

Not confirmed: the wallet signature step and the full lock, release and receipt chain were not run as part of writing this guide.

## 5. Scenario B: delivery fails, refund wanted

Follow steps 1 to 4 of Scenario A. On Settlement press "Evaluate Refund Action", approve, and execute (Escrow B, refund evidence, task T6.5). The T6.5 rerun is still pending and the short-deadline refund approach (D45) is undecided. Treat this scenario as unconfirmed.

## 6. Scenario C: the gateway blocks an action

On Trust, request an action the agents are not allowed to do, or one over budget. The gateway denies it. The decision appears in the collapsed "Gateway decision log". AI safety test results are in the collapsed section at the bottom of the Trust screen.

## 7. Scenario D: something goes wrong on screen

- "The gateway did not answer in time": the API did not answer within 8 seconds. Check that the API runs on port 4000, then press Retry.
- "You are not signed in": sign in again with the owner login.
- "Could not reach the gateway": the API or the database is down. Start it, then press Retry.

## 8. What to say about each feature

- Cardano: "Cardano testnet escrow (buyer-controlled prototype)". Test ADA has no monetary value.
- Midnight: "Midnight toolchain demo (example contract). Supplier eligibility is simulated." Do not claim a verified zero-knowledge proof below Level 1 (DECISIONS T5.4-R).

## 9. Not ready for a live run

Two things block the lock step in Scenario A:

- The owner wallet is not registered. Run the one-time script `tools/register-wallet.mjs` (see its header comment for the three steps).
- Supplier A has no `payee_address`. Set it with an `UPDATE suppliers` statement. Do not rerun `pnpm seed` afterwards, because it clears the registered wallet.

`PREPROD_WALLET_MNEMONIC` is not needed for the app flow. The owner's browser wallet signs through CIP-30 and the gateway submits. The mnemonic is read only by the manual scripts in `contracts/cardano/scripts/`. Never commit it.
