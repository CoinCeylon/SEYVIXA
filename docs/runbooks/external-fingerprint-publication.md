# External Publication Pack — Receipt-Signing Public Key Fingerprint (D41 / Blueprint §6.8)

- **Owner:** Abdul / Team
- **Status:** `PREPARED-AWAITING-HUMAN` (currently published inside Git in `README.md` and `docs/pitch-deck-script.md`; external publication outside Git is **not yet completed**).
- **Verified Fingerprint (derived from `keys/receipt-signing-public.json` via `node scripts/verify-receipt-fingerprint.mjs`):**
  `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`

---

## Ready-to-Paste Copy — Pitch Slide (Slide 10 / Verification)

> **Independent Receipt Verification (Zero Trust in SEYVIXA Server)**  
> Published Ed25519 Receipt Key Fingerprint:  
> `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`  
> Verify any receipt offline + on Cardano Preprod:  
> `node --env-file=.env tools/verifier/src/cli.ts --receipt receipt.json --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`

## Ready-to-Paste Copy — Demo Video Description & Competition Submission Form

> SEYVIXA TrustOS signed receipts (`receipt.v0`) are verified independently of our server using our published Ed25519 public key fingerprint: `3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba` (kid: `3a21702b80f00a29`).  
> Command: `node --env-file=.env tools/verifier/src/cli.ts --receipt <receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`

---

## Human Completion Checklist (Tick Only After Publishing Externally)

- [ ] Copied into submitted **Pitch Deck slides** — External link: `________________`
- [ ] Copied into **Demo Video description / frame** — External link: `________________`
- [ ] Copied into **UniHack 2026 submission form** — Submitted by / Date: `________________`
