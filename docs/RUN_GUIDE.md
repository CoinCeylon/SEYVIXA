# Run guide: the whole user flow, from start to end

For the product story, see `docs/USER_FLOW.md`. This file is the hands-on version: every step you click, in order, from starting the system to the final receipt. If it disagrees with `docs/blueprint-v4.4.md`, the Blueprint wins.

Test networks only. No real money. LKR is a simulated budget. Test ADA is not payment for it, and no conversion is ever shown. Never put a seed phrase, a private key or an API key in git, in chat or in a log.

The flow has four phases. Do them in this order.

| Phase | What | How often |
|---|---|---|
| 1 | Start the system | Every time |
| 2 | One-time setup: wallet, wallet registration, supplier payout address | Once |
| 3 | Use the app: request, approval, escrow, receipt | Every purchase |
| 4 | Other scenarios: refund, blocked action, errors | When needed |

Steps marked "not confirmed" were not run end to end.

## Phase 1: Start the system

You need Docker, Node.js 26.13.1 or newer and pnpm 12.23.0. Your `.env` must hold `DEMO_OWNER_LOGIN` and `DEMO_OWNER_PASSWORD`.

1. Start the database: `docker compose up -d db`
2. Apply migrations: `pnpm migrate`. Run `pnpm seed` only on a brand-new database. It resets the registered wallet (see Phase 2).
3. Start the API on port 4000: `pnpm --filter @seyvixa/api start`
4. Start the connectors on port 4100: `pnpm --filter @seyvixa/connectors start`
5. Build the web app, then start it: `pnpm --filter @seyvixa/web build`, then `pnpm --filter @seyvixa/web start`. Use this production build for demos. Dev mode is slow and can stay on loading skeletons.
6. Open http://localhost:3000

Not confirmed: these exact `--filter` commands (the package names were checked, the commands were not run from this file).

## Phase 2: One-time setup

Do this once. The live purchase in Phase 3 cannot finish without it. Steps 3.1 to 3.3 (sign in, request, compare quotes) work without it.

### Step 2.1: Get a wallet with test ADA

1. Install Lace or Eternl in your browser and create the wallet you want to keep for the demo.
2. Switch the wallet to the **Preprod** network. This is the test network.
3. Get free test ADA from the Cardano Preprod faucet. The escrow locks a fixed 5 test ADA, and fees come on top, so ask for more than 5.
4. Create a second account (or a second wallet). Copy its address, which starts with `addr_test1`. This will be the supplier's payout address in Step 2.3.

### Step 2.2: Register the owner wallet

The server must know your wallet's public key before it accepts your approval signature. There is no screen for this. A script does it. It never overwrites, so the first wallet you register stays. Do it yourself. Nobody else should run it for you.

1. Get the challenge. In a terminal in the repo root run:
   `node --env-file=.env tools/register-wallet.mjs challenge`
   Copy the text after `"message":`. It works once and expires after 5 minutes. If you are slow, run the command again.
2. Open the app in the browser that has your wallet, press F12 and open the Console. Paste this with your challenge text in `MESSAGE`. Use `window.cardano.eternl` for Eternl.

```js
const MESSAGE = "PASTE_THE_MESSAGE_HERE";
const api = await window.cardano.lace.enable();
const addrHex = (await api.getUsedAddresses())[0] ?? (await api.getUnusedAddresses())[0];
const payloadHex = [...new TextEncoder().encode(MESSAGE)].map(b => b.toString(16).padStart(2, "0")).join("");
const sig = await api.signData(addrHex, payloadHex);
console.log(JSON.stringify({ address: "PASTE_YOUR_addr_test1_ADDRESS", signature: sig.signature, key: sig.key }));
```

3. Approve the signature in the wallet.
4. Replace the address placeholder with your wallet's first receive address (the main wallet, not the second account). Save the JSON as `signed.json` in the repo root. It must look like `{"address":"addr_test1...","signature":"...","key":"..."}`.
5. Register: `node --env-file=.env tools/register-wallet.mjs register signed.json`
6. Success prints `{"ok":true,...}`. Delete `signed.json`.
7. Check: `docker exec seyvixa-db-1 psql -U seyvixa -d seyvixa -tAc "select payment_key_hash is not null from users where role='owner';"` should print `t`.

Common failures: the challenge expired, the address does not match the signing key, or the owner already has a wallet. Not confirmed: the console snippet with a real wallet. If the wallet reports a mismatch, tell the team.

### Step 2.3: Set the supplier's payout address

The gateway builds the purchase from the stored supplier. With no payout address, the lock step has nothing to pay. The seed leaves every supplier without one.

1. Take the second address from Step 2.1. It must be a normal payment address. Script addresses and mainnet addresses are refused.
2. Set it for Supplier A. Put the real address in place of `ADDR`:
   `docker exec seyvixa-db-1 psql -U seyvixa -d seyvixa -c "UPDATE suppliers SET payee_address='ADDR' WHERE name='Supplier A';"`
3. Check: `docker exec seyvixa-db-1 psql -U seyvixa -d seyvixa -c "SELECT name, payee_address FROM suppliers;"`
4. Restart the API so it reloads its settings.

Never run `pnpm seed` after Steps 2.2 and 2.3. It resets the wallet fields and undoes the registration.

## Phase 3: Use the app

### Screen and progress bar

A progress bar shows six stages. A "You are here" banner has a button to the next screen. The top menu has three screens: **Workspace** (Request), **Trust** (Approval) and **Settlement** (Escrow). The bar follows the screen you are on. It does not mean earlier steps are done.

### Step 3.1: Sign in (Workspace)

1. Open http://localhost:3000 and click **Workspace**.
2. Open the box **Owner sign-in**. Enter the owner login and password from `.env`.
3. Wait until the page has fully loaded, then press **Sign in**. If you sign in too early, the password can end up in the web address.
4. Check the badge at the top. **Live data from the gateway** means you are signed in. **Sample data (gateway not connected)** means you are not.

### Step 3.2: Create the request (Workspace)

1. Fill in the form **1. Create Procurement Request**: item name, quantity, deadline and budget. The budget is simulated LKR.
2. Press **Submit Procurement Request**.
3. A card called "Your purchase request" shows what you sent.

### Step 3.3: Compare the quotes (Workspace)

1. Read the supplier quotes below your request. Open "Agent activity" to see what the agents did.
2. The "Lowest eligible price" badge shows only when a quote carries an eligibility status. Live quotes do not carry one yet, so the badge may not appear.
3. Choose Supplier A. It is the one you gave a payout address in Step 2.3.

Not confirmed: how fast quotes appear after you submit. Tell the team if the list stays empty.

### Step 3.4: Approve the purchase (Trust)

Do steps 3.4 to 3.6 in one sitting. The approval expires 30 minutes after the gateway evaluates the action. If it expires, evaluate again.

1. Click **Trust** (or the button in the "You are here" banner).
2. Read "What the agents are allowed to do" and "Budget". You only read these.
3. In the approval panel press **Evaluate ESCROW_LOCK from Quote**. The gateway checks the purchase against the rules. Before you press it, the panel shows sample data under a green badge. That is a known issue.
4. Press **Connect CIP-30 Wallet**. Choose the wallet you registered in Step 2.2.
5. Press the sign button in the panel. Your wallet asks you to sign the exact purchase. A different wallet is rejected.
6. A green "approved" card appears. Press **Proceed to Screen 3: Prepare & Sign Escrow Lock**.

### Step 3.5: Lock the money (Settlement)

1. Check that the approval ticket is filled in.
2. Press **1. Prepare, Sign & Execute Lock**. Your wallet signs the transaction. The gateway submits it. This locks 5 test ADA in the escrow on Cardano Preprod.
3. Wait for confirmation. The stored transaction appears with a link to Cardanoscan.

### Step 3.6: Release the money (Settlement)

1. When the goods have arrived, press **Evaluate Release Action**.
2. Approve it with your wallet, then execute it.
3. The escrow pays the payout address from Step 2.3.

### Step 3.7: Check the receipt (Settlement)

1. Look at the receipt card. It is a signed record of the purchase.
2. To verify it outside the app, save the receipt in a private ignored place and run:
   `node --env-file=.env tools/verifier/src/cli.ts --receipt <private-local-receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`
3. Claim `VERIFIED` only if every check passes. The Midnight check stays labelled as a fallback.

Not confirmed: the wallet signing, lock, release and receipt chain (Steps 3.4 to 3.7) has not been run live yet.

## Phase 4: Other scenarios

### The delivery fails and you want a refund

Follow Steps 3.1 to 3.5. On Settlement press **Evaluate Refund Action**, approve it, and execute it. This is Escrow B. The refund deadline is fixed at 7 days (D45), which is too long for a demo, and the T6.5 rerun is pending. Show the refund as a recorded transaction, not a live one, until it is proven.

### The gateway blocks an action

On Trust, request an action the agents may not do, or one over budget. The gateway denies it. The decision shows in the collapsed "Gateway decision log". AI safety test results are in the collapsed section at the bottom of Trust.

### Something goes wrong on screen

- "The gateway did not answer in time": the API did not answer within 8 seconds. Check that the API runs on port 4000, then press Retry.
- "You are not signed in": sign in again (Step 3.1).
- "Could not reach the gateway": the API or database is down. Start it (Phase 1), then press Retry.

## What to say about each feature

- Cardano: "Cardano testnet escrow (buyer-controlled prototype)". Test ADA has no monetary value.
- Midnight: "Midnight toolchain demo (example contract). Supplier eligibility is simulated." Do not claim a verified zero-knowledge proof below Level 1 (DECISIONS T5.4-R).
