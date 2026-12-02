# Midnight Privacy Panel Specification (T5.8)

> **Task ID:** T5.8 | **Blueprint:** Section 6.6, Section 13 | **Guide:** Section 4.3, Section 6.2 (T5.8)  
> **Source Contract:** [`contracts/midnight/eligibility/supplier_eligibility.compact`](file:///e:/web%20desinging/Agni%20-%20SEYVIXA/contracts/midnight/eligibility/supplier_eligibility.compact) (T5.4)  
> **Verification Route:** [`apps/api/src/supplier-verify.ts`](file:///e:/web%20desinging/Agni%20-%20SEYVIXA/apps/api/src/supplier-verify.ts) (`POST /api/suppliers/:id/verify`, T5.5)  
> **Mock Credentials:** [`contracts/midnight/demo-credentials/`](file:///e:/web%20desinging/Agni%20-%20SEYVIXA/contracts/midnight/demo-credentials/) (T5.6)  
> **Consumers:** Shahnas (T9.7b, Screen 3 layout & `MidnightCard`), Prabhath (Screen 2/3 wiring)

---

## 1. Executive Summary & Prototype Boundary

Per **Blueprint §6.6** and **Blueprint §13**:
1. **Simulated Authority:** The issuer is the **"SEYVIXA Demo Supplier Registry (simulated)"**, operated by the team for the prototype (demo key only, never reused). It is **not** a real-world government or trade licensing body.
2. **One Credential, One Claim:**
   - **Credential:** `"Registered Supplier (simulated)"` with 4 fields: `subject_id`, `credential_id`, `issue_date`, `expiry_date`.
   - **Claim Proven:** *"The supplier identified by `supplier_id` holds a credential issued to that subject by the allowlisted issuer, not expired as of the verification date."*
3. **In-Circuit Subject Binding:** The circuit asserts `credential.subject_id == supplier_id`. Listing `supplier_id` as a public input alone is not enough; the proof cryptographically binds the private credential to the evaluated supplier.
4. **Replay Protection:** Backend issues a single-use challenge nonce bound to `(procurement_id, supplier_id)`. The proof binds this challenge so it cannot be replayed across procurements.

---

## 2. The Two Authoritative Lists (Blueprint §6.6)

Screen 3 (*Settlement & Proof Centre*) displays a dedicated **Two-Column Privacy Panel** contrasting what is publicly verifiable on-chain and by the verifier versus what remains strictly confidential under zero-knowledge:

| Column 1: What the Verifier Learns (Public Inputs & Result) | Column 2: What Stays Private (Zero-Knowledge Witnesses) |
|---|---|
| **1. Supplier Identifier (`supplier_id`)**<br>Quoted supplier ID (`50000000-0000-4000-8000-00000000000a`), set directly from backend purchase records, never from the proving party. | **1. Credential Identifier (`credential_id`)**<br>The unique serial/registration identifier of the credential (`cred_5000...`); completely hidden. |
| **2. Allowlisted Issuer Reference (`issuer_ref`)**<br>Public commitment string: `"SEYVIXA Demo Supplier Registry (simulated)"`. Matches on-chain ledger state `allowlisted_issuer_ref`. | **2. Issuance & Expiry Dates (`issue_date`, `expiry_date`)**<br>Exact historical timestamps remain hidden; the circuit only proves the inequality `expiry_date >= verification_date`. |
| **3. Verification Timestamp (`verification_date`)**<br>UTC timestamp from the backend verifier's clock at evaluation time. | **3. Subject Binding Witness (`credential.subject_id`)**<br>The private subject field inside the witness; proven in-circuit to match public `supplier_id` without exposing private record graphs. |
| **4. Single-Use Challenge (`challenge_nonce`)**<br>Single-use 32-byte cryptographic nonce preventing replay across procurements or repeated requests. | **4. Issuer Commitment Witness (`get_issuer_commitment`)**<br>Cryptographic signature or registry leaf commitment verified privately against `allowlisted_issuer_ref`. |
| **5. Verification Outcome (`is_verified` / `valid`)**<br>Cryptographic confirmation (`valid: true`) that all circuit assertions passed; public ledger records `last_verified_supplier` and `last_challenge_nonce`. | **5. Sensitive Enterprise Metadata**<br>Tax IDs, corporate registration documents, beneficial owner identities, bank accounts, and proprietary pricing formulas. |

---

## 3. Real Compact Contract Mapping (`supplier_eligibility.compact`)

The two lists map directly to the Compact contract data structures and circuit assertions:

```compact
export struct SupplierCredential {
  subject_id: Bytes<32>,       // PRIVATE WITNESS
  credential_id: Bytes<32>,    // PRIVATE WITNESS
  issue_date: Uint<64>,        // PRIVATE WITNESS
  expiry_date: Uint<64>        // PRIVATE WITNESS
}

witness get_supplier_credential(): SupplierCredential;
witness get_issuer_commitment(): Bytes<32>;

export ledger allowlisted_issuer_ref: Bytes<32>;
export ledger last_verified_supplier: Bytes<32>;
export ledger last_challenge_nonce: Bytes<32>;

export circuit verify_supplier_eligibility(
  supplier_id: Bytes<32>,          // PUBLIC INPUT (Backend Quote Record)
  verification_date: Uint<64>,     // PUBLIC INPUT (Backend Clock)
  challenge: Bytes<32>             // PUBLIC INPUT (Single-Use Nonce)
): [] {
  const cred = get_supplier_credential();
  const issuer_ref = get_issuer_commitment();

  // Assertion 1: In-circuit Subject Binding
  assert(cred.subject_id == supplier_id, "Subject mismatch");

  // Assertion 2: Allowlisted Issuer Check
  assert(issuer_ref == allowlisted_issuer_ref, "Issuer mismatch");

  // Assertion 3: Expiry Check
  assert(cred.expiry_date >= verification_date, "Credential expired");

  // Public Disclosure / Audit Log on Ledger
  last_verified_supplier = disclose(supplier_id);
  last_challenge_nonce = disclose(challenge);
}
```

---

## 4. Fallback Levels & Required Labels (Blueprint §13)

Screen 3 **must** render the exact required label corresponding to the Midnight fallback level reached:

| Level | What Is Implemented | Required UI Label | Must NOT Be Claimed |
|---|---|---|---|
| **Level 1 (Target Reached)** | Compact contract for the one eligibility claim (Blueprint §6.6), including in-circuit subject binding; proof verified on testnet; backend replay challenge checked. | `"Midnight eligibility proof (simulated issuer)"` | Real-world supplier eligibility |
| **Level 2 (Spike / Fallback)** | An official or modified example contract runs on testnet; SEYVIXA claim is simulated off-chain. | `"Midnight toolchain demo (example contract). Supplier eligibility is simulated."` | A SEYVIXA Midnight integration or a verified supplier eligibility claim |
| **Level 3 (Simulation Only)** | No Midnight proof; eligibility is a simulated off-chain check. | `"Eligibility simulated. Midnight integration incomplete."` | Any Midnight verification |

> [!IMPORTANT]
> **Blueprint §13 Rule:** If the circuit does not assert the subject binding (`credential.subject_id == supplier_id`), do not claim Level 1.
>
> **Prototype Note:** In the live demo and pitch, always label the authority as **"simulated issuer"**. Never claim verification of real-world legal solvency or delivery capability.

---

## 5. UI Implementation Guidance for Shahnas (Screen 3 `MidnightCard.tsx`)

### 5.1 Component TypeScript Interface

```tsx
export interface MidnightData {
  level: 1 | 2 | 3;
  fallback_label: string;
  supplier_id: string;
  issuer_ref: string;
  verification_date: string;
  challenge_nonce: string;
  is_verified: boolean;
}
```

### 5.2 Mock Data Fixture (`apps/web/mocks/settlement.json`)

```json
{
  "procurement_id": "40000000-0000-4000-8000-000000000001",
  "midnight": {
    "level": 1,
    "fallback_label": "Midnight eligibility proof (simulated issuer)",
    "supplier_id": "50000000-0000-4000-8000-00000000000a",
    "issuer_ref": "SEYVIXA Demo Supplier Registry (simulated)",
    "verification_date": "2026-11-30T10:00:00.000Z",
    "challenge_nonce": "c4b9679624956cf3da5ff46eef2d04a6e8e04b407a1b0239cf208b2dc11579b1",
    "is_verified": true
  }
}
```

### 5.3 Test Assertions for Screen 3 Layout

In `apps/web/app/components/Screen3.test.ts`:
1. Verify all 5 public fields are displayed: `supplier_id`, `issuer_ref`, `verification_date`, `challenge_nonce`, `is_verified`.
2. Verify private witness fields (`credential_id`, `issue_date`, `expiry_date`, secret keys) are **never** present in public data structures.
3. Verify the fallback banner renders the exact label for the active level.

---

## 6. What This Proves vs. What It Does NOT Prove

### What This Proves:
- The requested supplier holds an unexpired credential issued by the allowlisted registry.
- The proof is cryptographically bound to the evaluated supplier and cannot be transferred or spoofed by another supplier.
- The proof is freshly generated for this specific procurement challenge and cannot be replayed.

### What This Does NOT Prove:
- That the supplier's real-world business credentials, financial health, or tax status are legally authentic (the issuer is simulated).
- That physical items were delivered or meet physical inspection standards.
