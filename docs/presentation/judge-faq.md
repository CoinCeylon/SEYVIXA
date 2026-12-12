# SEYVIXA TrustOS — Judge FAQ (Honest, Evidence-Backed Answers)

**Q1: Can an AI agent bypass human approval or spend money on its own?**
No. Every agent tool call passes through `checkPolicy()` in `apps/api/src/policy.ts`. Agents only hold `supplier:search`, `quote:read`, `proposal:prepare`, and `budget:reserve` scopes—never escrow or approval scopes. Both `workflow.ts` and `agent-runner.ts` pause at mandatory human approval and revalidate policy, quote integrity, and supplier verification at execution time (TOCTOU protection).

**Q2: What stops two AI agents from overspending the same budget simultaneously?**
PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) in both `services/budget/src/guard.ts` and `services/budget/src/ledger.ts`. In our 10-way concurrent multi-connection test (10 parallel LKR 20,000 requests against LKR 100,000), exactly 5 succeed and 5 are blocked with `BUDGET_EXCEEDED`.

**Q3: Is your budget connected to a live bank account?**
No—and we label it honestly as **`Internal Ledger`** (`Simulated LKR budget — not real money`). Real bank/ERP integration is an external configuration boundary (`BUDGET_ERP_API_URL`), not fabricated.

**Q4: Is Midnight running live on Preview testnet right now?**
Yes, on the Midnight Preview testnet. Our Compact contract (`supplier_eligibility.compact`) is compiled and deployed (contract `0845581b...3317`), and on 11 Dec a fresh Level 1 verification ran through the real route `POST /api/suppliers/:id/verify` (tx `fe55976b...4e57`, Preview block `488478`, `verification_mode: "midnight_preview_zk"`). A replay of the same proof against a second challenge failed closed. Evidence: `docs/evidence/T5.4-midnight-eligibility.md` section 8. The issuer is **simulated** ("SEYVIXA Demo Supplier Registry"), so this shows the privacy mechanism, not real supplier legitimacy. The gateway reports Level 1 only when a proof verified through the fail-closed Preview indexer adapter (`MIDNIGHT_INDEXER_URL` / `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` must be set). Without them it honestly displays **`LEVEL 2 — Simulated verification`** and never fakes a Level 1 proof.

**Q5: Is the Cardano escrow fully trustless on mainnet?**
No. Testnet (Cardano Preprod) is the mandatory default, and mainnet is blocked. We added a policy-governed multi-party escrow lifecycle (`0008_escrow_lifecycle.sql` + `escrow-state-machine.ts`) covering supplier acknowledgement, delivery confirmation, and disputes, while honestly noting that the current on-chain Plutus V3 validator (`escrow.ak`) is a buyer-controlled Preprod prototype pending a multisig audit.

**Q6: Do you have paying customers yet?**
No. We have zero fabricated interviews or traction. We have a D23-compliant SME interview kit, a commercial validation strategy, and a 6-week shadow-mode institutional pilot ready for execution.
