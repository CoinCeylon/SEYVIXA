# Go-live guide: fix every blocker and run the live Preprod demo

Written for Abdul (project lead). It covers the whole path: start the stack, clear each blocker, run the live escrow, and finish the open decisions and housekeeping before the demo recording on 12 to 13 Dec 2026.

Read `docs/RUN_GUIDE.md` first for the screens and the start commands. This file is the checklist for what is still missing. If this file disagrees with `docs/blueprint-v4.4.md`, the Blueprint wins. If it disagrees with `docs/STATUS.md`, STATUS.md wins.

Rules that stay on the whole time: test networks only, no real money, LKR is a simulated budget, test ADA is not payment for it and no conversion is shown. Never put a seed phrase, a private key or an API key in git, in chat or in a log. Steps marked "not confirmed" were not run end to end.

## 1. Where things stand (checked on 4 Dec 2026)

| Item | State |
|---|---|
| Database container `seyvixa-db-1` | Running. Seeded. |
| Owner wallet | Not registered (the owner row has no payment key hash). |
| Supplier `payee_address` | Empty for Supplier A, B and C. |
| `.env`: Blockfrost, `RECEIPT_SIGNING_PRIVATE_KEY`, `CONNECTOR_GATEWAY_CREDENTIAL`, `GEMINI_API_KEY`, demo owner login | Set (real values, not placeholders). |
| `.env`: `PREPROD_WALLET_MNEMONIC` | Set. Used only by the manual scripts in `contracts/cardano/scripts/`, not by the app flow. |
| `.env`: `SERPER_API_KEY` | Empty. Needed only for live supplier web search. The seeded quotes work without it. Not confirmed for every path. |
| Live Escrow A lock and release | Never run. No live receipt exists. |

## 2. Blockers in order

Clear these one at a time. Each one needs the one before it.

### Blocker 1: A wallet with test ADA

1. Install Lace or Eternl in your browser. Create the wallet you want to keep for the demo.
2. Switch the wallet to the Preprod network.
3. Get free test ADA from the Cardano Preprod faucet. The fixed escrow amount is 5 test ADA (`ESCROW_AMOUNT_TADA=5.000000`). Ask for more than that, because transaction fees come on top.
4. Create a second account in the same wallet, or a second wallet. Its address will be Supplier A's payout address in Blocker 3.

### Blocker 2: Register the owner wallet (one time)

The server must know your wallet's public key before it accepts your approval signature. There is no screen for this. A script does it. It never overwrites, so the first wallet you register stays. You do this yourself. Nobody else should run it for you or ask for your wallet secrets.

1. In a terminal in the repo root, get the challenge:
   `node --env-file=.env tools/register-wallet.mjs challenge`
   Copy the text after `"message":`. It works once and expires after 5 minutes.
2. Open the app in the browser that has your wallet, press F12, and open the Console. Paste this with your challenge text in `MESSAGE`. Use `window.cardano.eternl` for Eternl.

```js
const MESSAGE = "PASTE_THE_MESSAGE_HERE";
const api = await window.cardano.lace.enable();
const addrHex = (await api.getUsedAddresses())[0] ?? (await api.getUnusedAddresses())[0];
const payloadHex = [...new TextEncoder().encode(MESSAGE)].map(b => b.toString(16).padStart(2, "0")).join("");
const sig = await api.signData(addrHex, payloadHex);
console.log(JSON.stringify({ address: "PASTE_YOUR_addr_test1_ADDRESS", signature: sig.signature, key: sig.key }));
```

3. Approve the signature in the wallet. Replace the address placeholder with your wallet's first receive address (`addr_test1...`). Save the JSON as `signed.json` in the repo root.
4. Register: `node --env-file=.env tools/register-wallet.mjs register signed.json`
5. Success prints `{"ok":true,...}`. Delete `signed.json`.
6. Check it: `docker exec seyvixa-db-1 psql -U seyvixa -d seyvixa -tAc "select payment_key_hash is not null from users where role='owner';"` should print `t`.

Common failures: the challenge expired, the address does not match the signing key, or the owner already has a wallet. The console snippet was not tested with a real wallet. If the wallet reports a mismatch, tell the team.

Never run `pnpm seed` after this. It resets the seeded wallet fields and undoes the registration.

### Blocker 3: Set Supplier A's `payee_address`

The gateway builds the action from the stored supplier row. With no address, the lock step has nothing to pay (D45).

1. Take the second Preprod address from Blocker 1. It must be a normal payment address (`addr_test1...`). Script addresses and mainnet addresses are refused.
2. Run, with the real address in place of `ADDR`:
   `docker exec seyvixa-db-1 psql -U seyvixa -d seyvixa -c "UPDATE suppliers SET payee_address='ADDR' WHERE name='Supplier A';"`
3. Check: `docker exec seyvixa-db-1 psql -U seyvixa -d seyvixa -c "SELECT name, payee_address FROM suppliers;"`
4. Only Supplier A needs an address for the Supplier A demo. Set B and C only if you want to buy from them.

### Blocker 4: Check the configuration

1. Restart the API so it reloads `.env`. The API refuses to start if a required value is missing or a placeholder.
2. Open the app, sign in, and check the green "Live data from the gateway" badge on `/workspace`.

## 3. Live run: Escrow A (lock and release)

Do these in one sitting. The action expires 30 minutes after the gateway evaluates it (D45). If it expires, evaluate again.

1. Sign in on `/workspace`. Open the seeded procurement or create a request.
2. On `/trust`, press "Evaluate ESCROW_LOCK from Quote". Do this only after Blockers 2 and 3 are done. Check the approval panel now shows real data, not the fixture.
3. Press "Connect CIP-30 Wallet", then the sign button. Sign with the wallet you registered. A different wallet is rejected.
4. On `/settlement`, press "1. Prepare, Sign & Execute Lock". The wallet signs the transaction. The gateway submits it. Wait for confirmation, then open the transaction on Cardanoscan.
5. Press "Evaluate Release Action", approve, and execute. The escrow pays the supplier address from Blocker 3.
6. Write the action ID, transaction IDs and times into `docs/evidence/DV4-live-preprod-proof.md` (the "Live-run record" table). Keep the commitment salt. A lock without a saved salt cannot be re-checked later. Not confirmed: how the salt is saved by the gateway. Read that evidence file before the run.
7. Verify the receipt with the standalone verifier. Keep the receipt file in an ignored private place:
   `node --env-file=.env tools/verifier/src/cli.ts --receipt <private-local-receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`
   Claim `VERIFIED` only if all checks pass. Check 6 (Midnight) stays labelled as a fallback.

## 4. Live run: Escrow B (refund)

This is not ready. The refund deadline is fixed at 7 days (D45, `REFUND_DEADLINE_OFFSET_MS`), but the demo needs a short deadline. Do not accept a caller-supplied deadline and do not change clocks. Resolve a server-side test deadline with Afnan first. The T6.5 evidence deadline was corrected, but the 90-second short-deadline refund is not shown on chain and needs a rerun. Until then, show the refund as a recorded transaction, not a live one.

## 5. Decisions only you can make

| # | Decision | What is needed |
|---|---|---|
| 1 | D40: how the receipt private key reaches the server `.env` | Fill in the channel. Never chat or git. The key is already set locally. |
| 2 | D41: second public place for the key fingerprint | Put `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba` in the slide, the demo video or the submission document. T8.2 stays open until then. |
| 3 | D45 short deadline for Escrow B | Choose the server-side test deadline with Afnan (section 4). |
| 4 | Midnight level | Either a real proof on Preview (Level 1) or keep Level 2 with the simulated label. Never claim a verified proof below Level 1 (DECISIONS T5.4-R). |
| 5 | D42 owner confirmation wiring | The confirmation code in `services/agents` is correct but not wired into any live path. Choose the path with Divejikan, or add a DECISIONS entry that it is a library-only prototype. |
| 6 | `/trust` approval source | Approval uses `quotes[0]`. The right fix passes the quote the gateway evaluated. |
| 7 | `/trust` fixture panel | The approval panel shows fixture data under the green "Live data" badge until you press Evaluate. Decide whether to hide it until then. |
| 8 | Interview log (I2) | Finish `docs/evidence/interview-log.md`. |

## 6. Housekeeping

1. **Disk space.** Drive C: has 0 GB free. Free some space. Git, Docker and the database may fail without it.
2. **Merge order for the open docs PRs.** Merge #153 (adds `RUN_GUIDE.md` and the `.gitignore` entry), then #154 (README and STATUS), then the PR that adds this file. Each needs a non-author reviewer (D42).
3. **Old worktrees.** `SEYVIXA-ui`, `SEYVIXA-run`, `SEYVIXA-t15`, `SEYVIXA-doc` and the tooling folder `_pw` can be removed after merging. Stop the servers on ports 3000, 3001, 4000 and 4100 first. Use PowerShell `Get-NetTCPConnection -LocalPort N` and `Stop-Process`, because `pkill` does not work on Windows.
4. **Your own checkout.** It is on the old branch `feat/abdul/T1.2a-policy-check` with an uncommitted `docs/DECISIONS.md`. Commit or stash that change, then switch to `development` and pull.
5. **Password in the URL.** If you ever signed in before the page finished loading, the demo password can be in your browser history and the web log. Clear the history. Consider changing `DEMO_OWNER_PASSWORD`.
6. **Production build for demos.** Use `build` then `start` for the web app. Dev mode is slow.

## 7. Day-before-recording checklist

1. Blockers 1 to 4 done.
2. Escrow A lock and release done once, with the salt kept and the receipt verified.
3. The Cardano label reads "Cardano testnet escrow (buyer-controlled prototype)". The Midnight label reads "Midnight toolchain demo (example contract). Supplier eligibility is simulated." unless Level 1 is real.
4. The second fingerprint publication (D41) is in the video or slide.
5. The stack starts from a clean machine using only `docs/RUN_GUIDE.md`.
6. The refund is shown as a recorded transaction unless Escrow B has been rerun.
7. Disk space on C: is free.
