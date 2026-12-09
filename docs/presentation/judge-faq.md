# SEYVIXA TrustOS — Judge FAQ (Honest, Evidence-Backed Answers)

**Q1: Can an AI agent bypass human approval or spend money on its own?**
No. Every agent tool call passes through `checkPolicy()` in `apps/api/src/policy.ts`. Agents only hold `supplier:search`, `quote:read`, `proposal:prepare`, and `budget:reserve` scopes—never escrow or approval scopes. Both `workflow.ts` and `agent-runner.ts` pause at mandatory human approval and revalidate policy, quote integrity, and supplier verification at execution time (TOCTOU protection).

**Q2: What stops two AI agents from overspending the same budget simultaneously?**
PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) in both `services/budget/src/guard.ts` and `services/budget/src/ledger.ts`. In our 10-way concurrent multi-connection test (10 parallel LKR 20,000 requests against LKR 100,000), exactly 5 succeed and 5 are blocked with `BUDGET_EXCEEDED`.

**Q3: Is your budget connected to a live bank account?**
No—and we label it honestly as **`Internal Ledger`** (`Simulated LKR budget — not real money`). Real bank/ERP integration is an external configuration boundary (`BUDGET_ERP_API_URL`), not fabricated.

**Q4: Is Midnight running live on Preview testnet right now?**
Our Compact contract (`supplier_eligibility.compact`), deployment script (`deploy-preview.mjs`), and fail-closed Preview GraphQL verifier (`createMidnightPreviewVerifier`) are implemented and tested. Without live Preview credentials (`MIDNIGHT_INDEXER_URL` / `MIDNIGHT_CONTRACT_ADDRESS`), the system honestly displays **`LEVEL 2 — Simulated verification`** and never fakes a Level 1 proof.

**Q5: Is the Cardano escrow fully trustless on mainnet?**
No. Testnet (Cardano Preprod) is the mandatory default, and mainnet is blocked. We added a policy-governed multi-party escrow lifecycle (`0008_escrow_lifecycle.sql` + `escrow-state-machine.ts`) covering supplier acknowledgement, delivery confirmation, and disputes, while honestly noting that the current on-chain Plutus V3 validator (`escrow.ak`) is a buyer-controlled Preprod prototype pending a multisig audit.

**Q6: Do you have paying customers yet?**
No. We have zero fabricated interviews or traction. We have a D23-compliant SME interview kit, a commercial validation strategy, and a 6-week shadow-mode institutional pilot ready for execution.
