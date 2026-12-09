# SEYVIXA TrustOS — Policy-Governed Escrow Lifecycle Architecture

## Architectural Evolution

SEYVIXA advances its escrow system from a bare buyer-controlled lock/release prototype into a **policy-governed, multi-party procurement settlement lifecycle** while preserving 100% compatibility with the existing Cardano Preprod Aiken Plutus V3 validator (`contracts/cardano/validators/escrow.ak`).

### Honest Layer Separation
- **Policy & Governance Layer (`0008_escrow_lifecycle.sql`, `apps/api/src/escrow-state-machine.ts`)**: Enforces multi-party workflow states, role-based transition guards (`owner`, `supplier`, `arbiter`, `system`), delivery confirmation, dispute initiation/resolution, time-based expiration, duplicate-settlement prevention, and immutable append-only audit events (`escrow_lifecycle_events`).
- **On-Chain Cardano Preprod Layer (`contracts/cardano/validators/escrow.ak`, `services/chain/src/*`)**: Enforces UTxO locking with salted `action_commitment`, buyer-signed `Release` paying `>= locked_amount` to the registered supplier, and post-deadline buyer-signed `Refund`. **Honesty note:** Because the current on-chain Plutus V3 validator checks buyer signature (not a 2-of-3 on-chain arbiter multisig), on-chain custody remains a buyer-controlled Preprod prototype until a multi-sig Plutus V3 upgrade is audited.

## Escrow State Machine

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> FUNDED : owner (verified Preprod lock txHash)
  CREATED --> CANCELLED : owner
  CREATED --> EXPIRED : system/owner (after deadline)
  FUNDED --> SUPPLIER_ACKNOWLEDGED : supplier
  FUNDED --> DISPUTED : owner / supplier
  FUNDED --> EXPIRED : system/owner (after deadline)
  SUPPLIER_ACKNOWLEDGED --> DELIVERY_PENDING : supplier
  SUPPLIER_ACKNOWLEDGED --> DISPUTED : owner / supplier
  DELIVERY_PENDING --> DELIVERY_CONFIRMED : owner
  DELIVERY_PENDING --> DISPUTED : owner / supplier
  DELIVERY_CONFIRMED --> RELEASE_PENDING : owner
  DISPUTED --> RELEASE_PENDING : arbiter / owner (resolved for supplier)
  DISPUTED --> REFUND_PENDING : arbiter / owner (resolved for buyer)
  EXPIRED --> REFUND_PENDING : owner / arbiter
  RELEASE_PENDING --> RELEASED : owner/system (verified Preprod release txHash)
  REFUND_PENDING --> REFUNDED : owner/system (verified Preprod refund txHash)
```

## Security Controls Enforced

1. **No AI Agent Signing or Escrow Control:** AI agents are not a valid `EscrowActorRole` and never touch private keys or CIP-30 signing.
2. **Role Enforcement:** Only `supplier` can transition to `SUPPLIER_ACKNOWLEDGED` / `DELIVERY_PENDING`; only `owner` can confirm delivery; `arbiter` or `owner` resolves `DISPUTED` records.
3. **Duplicate Settlement & Replay Protection:** `RELEASED`, `REFUNDED`, and `CANCELLED` are terminal states; `idempotency_key` conflicts across owners or parameters are rejected (`409`).
4. **Testnet-Only Default:** `createEscrowLifecycle` rejects non-`addr_test1...` script addresses; mainnet deployment is blocked by default.
5. **Immutable Audit Trail:** PostgreSQL trigger `escrow_lifecycle_events_append_only_trg` blocks `UPDATE` and `DELETE`.
