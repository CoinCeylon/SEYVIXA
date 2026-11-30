# BA — Make execute real (T1.3b, T1.3c, T2.4)

**Status: READY after Abdul merges PR #77 and says go.** Plan first. No code before Abdul approves the plan. Security-critical: own PR, D42 review by someone other than the author.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Tasks in this bundle

| ID | Task | Guide acceptance criteria | Target |
|---|---|---|---|
| T1.3b | Real executors for execute (chain actions) | A transaction that does not match the stored action is refused and never submitted. No lock is held during the external call. | 3 Dec |
| T2.4 | Pre-submit checks with `inspectSignedTx` (datum buyer equals the registered key hash, witness present, required signers) | A transaction that does not match the stored action is refused. | 5 Dec |
| T1.3c | Reconciliation on retry and on start-up | A retry never builds a second transaction. An interrupted execution is retried without a duplicate effect (P0-6). | 5 Dec |

T2.4 is done inside T1.3b: the executors call `inspectSignedTx` before `submitTx`. Keep one commit per task id.

## Read first (do not re-derive)

- `apps/api/src/execute.ts` and `execute.test.ts` (T1.3a: transition and outcome, injected executors, `savepointTransaction`). Do not change the three-phase shape.
- `services/chain/src/inspect-submit-tx.ts` (`inspectSignedTx`, `submitTx`), `lock-tx.ts`, `settlement-tx.ts`, `tx-status.ts`.
- `apps/api/src/approvals.ts`, `tickets.ts`, `owner-scope.ts`, `connector-client.ts`.
- Blueprint Sections 6.2 (execute, TOCTOU, retry and reconciliation), 6.5, 6.7, 7. DECISIONS D17, D46, D47, D50, D52 and the T1.3a PR text.

## Goal

Make `POST /api/actions/execute` submit real owner-signed escrow transactions: lock, release and refund. Make an interrupted execution recoverable without a second transaction.

## What is already decided (do not redo)

- Execute is the only place that submits a transaction. The wallet signs but never submits (Blueprint 7).
- The caller sends only the action id, the ticket and the `signed_tx`. The stored action is the only truth. Reason code for a mismatch is `TX_MISMATCH` (D4). Add no new reason codes.
- For a chain call, the transaction id is computed from the signed transaction and stored in the **transition** transaction, before submission (Blueprint 6.2). Use it as `actions.external_ref`.
- ESCROW_LOCK: approval is the message signature (T2.3). ESCROW_RELEASE and ESCROW_REFUND: the owner's transaction signature on the exact stored transaction is the approval, checked by `inspectSignedTx`; they copy the lock's payload, hash and salt (D46).
- Release and refund may run only after the lock action SUCCEEDED (D46 says execute checks this).
- Registration route decision: option A. No registration route is added.
- Reservation rule kept from T1.3a: an action with a bound reservation commits it on success and releases it on failure. The owner's lock binds none (D47). Propose where the lock's success should commit the procurement's reservation, and ask Abdul. Do not guess.
- D51 read tools are Bundle BC, not this bundle.

## Needs Abdul's decision in your plan (propose, then wait)

1. What `SUCCEEDED` means for a chain call: Blueprint 6.2 says confirmed on testnet. Propose how execute waits or does not wait (for example `UNKNOWN` until `getTxStatus` shows confirmed, then reconciliation completes it). Use `CONFIRMATION_DEPTH` from config.
2. Where the executors read chain data and the submitter from (config names, injectable for tests).
3. The `chain_transactions` row (kind, tx_hash, `escrow_utxo_ref`, `action_commitment`, status): when it is written (transition or outcome).

## Must not do

New endpoints, tables, modules, networks or reason codes. Real money. Any live submit from a test unless Abdul says so (use fakes; live runs belong to DV1). Printing keys, tickets or signed transactions in logs.

## Tests to write

- Valid signed lock, release and refund each go through (fake submitter), with the transaction id stored before submission.
- Wrong datum, wrong amount, wrong signer, missing witness, wrong network, a transaction for another action: `TX_MISMATCH`, nothing submitted, action unchanged.
- Release or refund before the lock succeeded, and a second release after a refund, are refused.
- Submit throws: `UNKNOWN`, reservation held. Retry: same action id, same transaction id, never a second built transaction (P0-6).
- Reconciliation: confirmed gives `SUCCEEDED`. Not found with the window open resubmits the identical signed transaction. Not found after the window gives `FAILED`. Runs on retry and at start-up for `EXECUTING` and `UNKNOWN`.

## Definition of done

All tests pass, `tsc` is clean, full `apps/api` suite green. PR description lists the decisions you asked and the answers. Update `docs/STATUS.md` rows this bundle changes. Stop and report. Do not start BB.
