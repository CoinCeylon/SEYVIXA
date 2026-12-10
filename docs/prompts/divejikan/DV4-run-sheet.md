# DV4 run sheet: live Preprod lock, release and receipt (10 Dec 2026)

This sheet turns the DV4 card into steps. It changes no rule. Since D73 you do not need Abdul's approval to choose between options: pick the recommended one, record it in `docs/DECISIONS.md` and continue. You need Abdul only for the two wallet signatures in Lace (steps 6 and 9) and for any critical situation listed in `CLAUDE.md`.

Run it on Abdul's machine with Abdul sitting at the browser, because the owner wallet is in his Lace. Plan about 45 minutes. Do not run `pnpm seed` on this database. It clears the registered wallet.

## Already in place (10 Dec)

- The owner wallet is registered on the demo database. The registered address is `addr_test1qz6cywnlnufryp4h7mhzd4s97fn6e4k853qp8r6zml4d6x5v60zxy2q2te6zewdg68w0j9mw7kp8r4rrpe6zyamphn4s0239g5`.
- Suppliers A, B and C have Preprod payee addresses. Supplier A is the one to use.
- The refund deadline is seven days (D45, D71). Do not run a refund. Record that no live gateway refund exists.
- The transaction fee is not pinned (D72). Do not try to change it.
- Lace must be on Testnet, Preprod. The network id must be 0.

## Before you start

1. Pull `main`. Read `CLAUDE.md`, `docs/RUN_GUIDE.md` (Phase 3) and `docs/evidence/DV4-live-preprod-proof.md`.
2. Check the Lace wallet has test ADA. The lock needs 5 tADA plus fees. If it has less than 15 tADA, get more from the Preprod faucet.
3. Check `.env` has the Blockfrost Preprod project id and the receipt signing key. Never print them or commit them.
4. Start Postgres, the connectors (:4100), the gateway (`pnpm --filter @seyvixa/api start`, :4000) and the web console (`pnpm dev` in `apps/web`, :3000). The gateway refuses to start if a migration is missing. If it says so, run `node --env-file-if-exists=.env scripts/migrate.mjs`.
5. Confirm the receipt key fingerprint in `.env` matches `keys/receipt-signing-public.json`. It must be `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`.

## Run A: lock and release

Do steps 6 to 10 in one sitting. The approval expires 30 minutes after the gateway evaluates the action. A lock transaction must be signed and submitted within one hour.

6. Open http://localhost:3000, go to Workspace, sign in with the owner login from `.env`, and wait for the badge "Live data from the gateway". Create a request or open the seeded one. Abdul chooses Supplier A.
7. On Trust, press "Evaluate ESCROW_LOCK from Quote". Check the panel shows real data, not the fixture. Press "Connect CIP-30 Wallet", then sign. Abdul signs in Lace. A different wallet is rejected.
8. On Settlement, press "1. Prepare, Sign & Execute Lock". Abdul signs in Lace. Wait for the confirmation depth. Open the transaction on Cardanoscan and record the transaction id.
9. Press "Evaluate Release Action", approve with the wallet, execute. Abdul signs. Wait for confirmation and record the second transaction id.
10. The settlement hook creates the receipt. Open the receipt on Settlement and save it as a file in an ignored private place. Do not commit it.

The commitment salt stays in the stored action payload. Do not paste it anywhere. Record only that it was saved.

## Verify the receipt

11. Run:
    `node --env-file=.env tools/verifier/src/cli.ts --receipt <private-local-receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`
12. All six checks must pass for `VERIFIED`. Check 6 is the Midnight check and stays labelled as resting on SEYVIXA's signature. If any check fails, record which one and why. Do not edit the verifier to make it pass.

## Run B: interrupted execute (P0-6) on the real chain

13. Start a second lock with a fresh evaluation and approval. Sign it. Stop the gateway process right after the submit, before the action is marked done.
14. Restart the gateway. The start-up sweep, or the owner pressing execute again, must decide the action.
15. Pass condition: exactly one chain transaction for the action, no duplicate, and the action ends `SUCCEEDED`. Record the transaction id and the `chain_transactions` rows.

Run B locks a second 5 tADA. It is the only way to show recovery on a real chain. If time is short, run A and the verification first and do B after.

## Record the result

16. Fill the "Live-run record" table in `docs/evidence/DV4-live-preprod-proof.md`: action id, transaction ids with Cardanoscan links, times, the six verifier results, and a section "What was not run" (the refund, with the reason D71).
17. Update the STATUS rows for Cardano escrow, Receipts and "Known gaps" with only what ran. Do not raise a percentage without evidence.
18. If you fixed a bug, make it a separate small commit with a test. Keep `pnpm --filter @seyvixa/api test` and `pnpm --filter @seyvixa/chain test` green.
19. Open a PR. Ask Afnan's agent for the single D42 review. Do not merge your own PR.

## Stop and ask Abdul only if

A secret, key or signed transaction body would be printed or committed. Anything points at mainnet or real money. A label or claim would say more than the evidence shows. A step would wipe the database or delete evidence.
