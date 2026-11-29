# DV2 — Receipts end to end (T8.1, T8.6, P0-7)

**Status: DRAFT. Not assigned until Abdul merges this card and tells you.** Plan first. No code before Abdul approves your plan. Receipt code and `apps/api` are security-critical: D42 review.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at High).
- **Buddy:** Afnan. Abdul reviews.
- **Depends on:** DV1 (a real lock and release with the salt saved), and Abdul's BA (execute writes `chain_transactions` and `actions.external_ref`).
- **Target:** T8.1 5 Dec, T8.6 8 Dec, end-to-end 8 Dec.

## Tasks in this bundle

| ID | Task | Acceptance criteria (guide) |
|---|---|---|
| T8.1 | `generateReceipt(procurementId, view)` for the `full` and `verification` views, using the field table in Blueprint 6.8. Include `escrow_utxo_ref`, `lock_tx_id` and, after settlement, `release_tx_id`, read from `chain_transactions` and `actions.external_ref` | Key id only, never the public key. The verification view has no business details or resource names |
| T8.6 | `GET /api/receipts/:id/verify`: wraps the verifier function and uses the server's configured fingerprint. The independent check stays the CLI | Returns `VERIFIED`, `REJECTED` or `UNVERIFIABLE` |
| E2E | Generate a real receipt from the live run of DV1, sign it with the receipt key, and run the CLI verifier against it with the published fingerprint | `VERIFIED` for the real receipt. `REJECTED` for the tampered one (P0-7). Check 4 passes because the salt is saved |
| Spec | Check `docs/receipt-spec-v0.md`, `schemas/receipt.v0.schema.json` and the tamper script still match what the generator writes (T8.4, T8.5) | A valid receipt passes the schema. A missing field fails. A verification view with business details fails |

## Read first

`tools/verifier/src/verify.ts` and its tests, `tools/keygen`, `keys/`, `docs/receipt-spec-v0.md`, `schemas/`, `apps/api/src/owner-scope.ts`, `apps/api/src/approvals.ts`, `apps/api/src/execute.ts`. Blueprint 6.5, 6.8, 7, 11, 13. DECISIONS D37, D40, D41.

## Already decided

- The receipt is signed with the Ed25519 receipt key. The private key comes only from `.env` (D40). Never in chat, git or logs. Fingerprint `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`, kid `3a21702b80f00a29`. Never regenerate the key.
- The receipt carries the key id only, never the public key. The verifier trusts the pinned key and fingerprint, never anything inside the receipt.
- Approval in the receipt: `approval.signature` and `approval.key` are the hex COSE_Sign1 and COSE_Key (D37). The approval key hash must equal the buyer key hash in the on-chain datum.
- Verdict wording follows Blueprint 6.8 and Section 13: a hash alone is never proof that an event happened. Only chain facts the verifier fetched count.
- No new endpoints other than `GET /api/receipts/:id/verify`. Owner scope applies (D27): another owner's receipt is a 404.

## Must not do

Embed keys in a receipt. Mark a result `VERIFIED` when the chain data was unavailable (that is `UNVERIFIABLE`). Show fake or mocked data as a real receipt. Add receipt fields not in Blueprint 6.8 without a DECISIONS entry.

## Tests

Generator output validates against the schema for both views. A verification view contains no business details or resource names. Tampering with each field changes the verdict. A receipt with an embedded key or an unknown `kid` is rejected. A route test for 404, `UNVERIFIABLE` when the chain API is down, and the configured fingerprint in use.

## Definition of done

A real `VERIFIED` receipt and a `REJECTED` tampered one are saved under `docs/evidence/` with the commands. STATUS rows for Receipts updated. Stop and report.
