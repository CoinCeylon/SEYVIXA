// contracts/midnight/eligibility/test/issuer_seed.test.mjs — T5.6 Issuer Seed Tool Unit & Contract Tests
// Blueprint §6.6, §11, §13; SEED_SPEC §6; Guide §4.3, §6.2 (T5.6)
//
// Verifies that:
//  1. The issuer seed tool generates valid mock supplier credentials adhering to SEED_SPEC §3.4 & §6.
//  2. Only Supplier A passes eligibility verification, while Supplier B (expired) and Supplier C (unauthorized) fail.
//  3. Compact contract circuits accurately enforce in-circuit subject binding, issuer checking, and expiry checking.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import {
  ALLOWLISTED_ISSUER_REF,
  UNAUTHORIZED_ISSUER_REF,
  computeCredentialLeaf,
  createProofPayload,
  issueAllCredentials,
  uuidToBytes32,
  CREDENTIALS_DIR,
  SUPPLIER_SPECS,
} from "../../scripts/seed-credentials.mjs";

import {
  Contract,
  circuitSignatures,
} from "../managed/contract/index.js";
import {
  createConstructorContext,
  createCircuitContext,
  sampleContractAddress,
} from "@midnight-ntwrk/compact-runtime";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("T5.6 — Midnight Issuer Seed Tool & Mock Supplier Verification", () => {
  const NOW = new Date("2026-11-30T10:00:00.000Z");
  const NOW_SEC = BigInt(Math.floor(NOW.getTime() / 1000));

  // 32-byte representation of allowlisted and unauthorized issuers
  const allowlistedIssuerBytes = new Uint8Array(32).fill(0xaa);
  const unauthorizedIssuerBytes = new Uint8Array(32).fill(0xee);

  // Helper function to setup compact contract
  function setupContract(credentialWitness, issuerRefWitness) {
    const witnesses = {
      get_supplier_credential: (ctx) => [ctx.privateState, credentialWitness],
      get_issuer_commitment: (ctx) => [ctx.privateState, issuerRefWitness],
    };
    return new Contract(witnesses);
  }

  async function createExecutionContext(contract, onChainIssuerRef = allowlistedIssuerBytes) {
    const coinPublicKey = new Uint8Array(32);
    const constrCtx = createConstructorContext({}, coinPublicKey);
    const initResult = await contract.initialState(constrCtx, onChainIssuerRef);

    return createCircuitContext({
      circuitId: "verify_supplier_eligibility",
      contractAddress: sampleContractAddress(),
      coinPublicKeyOrZswapState: initResult.currentZswapLocalState,
      contractState: initResult.currentContractState,
      privateState: initResult.currentPrivateState,
    });
  }

  describe("1. Credential Generation & File Artifacts (SEED_SPEC §6)", () => {
    it("generates deterministic credentials and index manifest in demo-credentials/", () => {
      const res = issueAllCredentials(CREDENTIALS_DIR);
      assert.ok(existsSync(res.manifestPath), "Manifest file must exist");

      const manifestContent = JSON.parse(readFileSync(res.manifestPath, "utf8"));
      assert.equal(manifestContent.allowlisted_issuer_ref, ALLOWLISTED_ISSUER_REF);
      assert.equal(manifestContent.suppliers.length, 3);

      for (const key of ["a", "b", "c"]) {
        const filePath = resolve(CREDENTIALS_DIR, `supplier-${key}.json`);
        assert.ok(existsSync(filePath), `supplier-${key}.json must exist`);

        const cred = JSON.parse(readFileSync(filePath, "utf8"));
        const spec = SUPPLIER_SPECS[key];

        assert.equal(cred.subject_id, spec.id);
        assert.equal(cred.credential_id, spec.credentialId);
        assert.equal(cred.issuer, spec.issuer);
        assert.equal(cred.issuer_ref, spec.issuerRef);
        assert.equal(cred.issue_date, spec.issueDate);
        assert.equal(cred.expiry_date, spec.expiryDate);
        assert.equal(cred.status, spec.status);
        assert.equal(cred.expected_verification, spec.expectedVerification);

        // Verify leaf hash
        const expectedLeaf = computeCredentialLeaf(
          spec.id,
          spec.credentialId,
          spec.issueDate,
          spec.expiryDate,
          spec.issuerRef
        );
        assert.equal(cred.leaf_hash, expectedLeaf);
      }
    });
  });

  describe("2. Backend Verification Invariants (T5.5 / Guide T5.6: Passes ONLY for Supplier A)", () => {
    // Simulated verification logic matching apps/api/src/supplier-verify.ts
    function evaluateProof({ supplierId, proof, verificationDate = NOW }) {
      const proofSubjectId = String(proof.subject_id ?? "");
      const proofIssuerRef = String(proof.issuer_ref ?? "");
      const proofExpiryDate = proof.expiry_date ? new Date(String(proof.expiry_date)) : null;

      if (proofSubjectId !== supplierId) {
        return {
          valid: false,
          reason: `Subject mismatch: credential subject (${proofSubjectId}) does not match evaluated supplier (${supplierId})`,
        };
      }

      if (proofIssuerRef !== ALLOWLISTED_ISSUER_REF) {
        return {
          valid: false,
          reason: `Issuer mismatch: credential issued by '${proofIssuerRef}', expected allowlisted registry '${ALLOWLISTED_ISSUER_REF}'`,
        };
      }

      if (proofExpiryDate && proofExpiryDate < verificationDate) {
        return {
          valid: false,
          reason: `Credential expired: credential expired on ${proofExpiryDate.toISOString()}, verification date is ${verificationDate.toISOString()}`,
        };
      }

      return { valid: true };
    }

    it("verifies Supplier A successfully (Valid unexpired credential from allowlisted issuer)", () => {
      const credA = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-a.json"), "utf8"));
      const proofA = createProofPayload(credA, "test-nonce-123");

      const res = evaluateProof({
        supplierId: credA.subject_id,
        proof: proofA,
        verificationDate: NOW,
      });

      assert.equal(res.valid, true);
      assert.equal(res.reason, undefined);
    });

    it("rejects Supplier B: Credential expired (expired Jan 2025)", () => {
      const credB = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-b.json"), "utf8"));
      const proofB = createProofPayload(credB, "test-nonce-123");

      const res = evaluateProof({
        supplierId: credB.subject_id,
        proof: proofB,
        verificationDate: NOW,
      });

      assert.equal(res.valid, false);
      assert.ok(res.reason?.includes("Credential expired"));
    });

    it("rejects Supplier C: Non-allowlisted issuer (unauthorized rogue registry)", () => {
      const credC = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-c.json"), "utf8"));
      const proofC = createProofPayload(credC, "test-nonce-123");

      const res = evaluateProof({
        supplierId: credC.subject_id,
        proof: proofC,
        verificationDate: NOW,
      });

      assert.equal(res.valid, false);
      assert.ok(res.reason?.includes("Issuer mismatch"));
    });

    it("enforces subject binding: rejects Supplier A credential when presented for Supplier B", () => {
      const credA = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-a.json"), "utf8"));
      const credB = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-b.json"), "utf8"));
      const proofA = createProofPayload(credA, "test-nonce-123");

      // Attempt to verify Supplier B with Supplier A's credential
      const res = evaluateProof({
        supplierId: credB.subject_id,
        proof: proofA,
        verificationDate: NOW,
      });

      assert.equal(res.valid, false);
      assert.ok(res.reason?.includes("Subject mismatch"));
    });
  });

  describe("3. In-Circuit Compact Contract Invariants (Midnight Level 1)", () => {
    it("executes circuit successfully for Supplier A witness", async () => {
      const credA = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-a.json"), "utf8"));
      const subjectBytes = uuidToBytes32(credA.subject_id);
      const credIdBytes = new Uint8Array(32);
      credIdBytes[0] = 0x01;
      const challengeBytes = new Uint8Array(32).fill(0xcc);

      const witness = {
        subject_id: subjectBytes,
        credential_id: credIdBytes,
        issue_date: BigInt(credA.issue_timestamp),
        expiry_date: BigInt(credA.expiry_timestamp),
      };

      const contract = setupContract(witness, allowlistedIssuerBytes);
      const ctx = await createExecutionContext(contract, allowlistedIssuerBytes);

      const res = await contract.circuits.verify_supplier_eligibility(
        ctx,
        subjectBytes,
        NOW_SEC,
        challengeBytes
      );

      assert.ok(res, "Circuit execution succeeded");
      assert.deepEqual(res.result, []);
    });

    it("circuit assertion rejects in-circuit subject mismatch", async () => {
      const credA = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-a.json"), "utf8"));
      const credB = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-b.json"), "utf8"));

      const subjectBytesA = uuidToBytes32(credA.subject_id);
      const subjectBytesB = uuidToBytes32(credB.subject_id);
      const credIdBytes = new Uint8Array(32);
      const challengeBytes = new Uint8Array(32).fill(0xcc);

      const witnessA = {
        subject_id: subjectBytesA,
        credential_id: credIdBytes,
        issue_date: BigInt(credA.issue_timestamp),
        expiry_date: BigInt(credA.expiry_timestamp),
      };

      const contract = setupContract(witnessA, allowlistedIssuerBytes);
      const ctx = await createExecutionContext(contract, allowlistedIssuerBytes);

      // Evaluate Supplier B with Supplier A's witness
      await assert.rejects(
        async () => {
          await contract.circuits.verify_supplier_eligibility(
            ctx,
            subjectBytesB,
            NOW_SEC,
            challengeBytes
          );
        },
        /Subject mismatch/
      );
    });

    it("circuit assertion rejects expired credential witness (Supplier B)", async () => {
      const credB = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-b.json"), "utf8"));
      const subjectBytesB = uuidToBytes32(credB.subject_id);
      const credIdBytes = new Uint8Array(32);
      const challengeBytes = new Uint8Array(32).fill(0xcc);

      const witnessB = {
        subject_id: subjectBytesB,
        credential_id: credIdBytes,
        issue_date: BigInt(credB.issue_timestamp),
        expiry_date: BigInt(credB.expiry_timestamp), // Expired
      };

      const contract = setupContract(witnessB, allowlistedIssuerBytes);
      const ctx = await createExecutionContext(contract, allowlistedIssuerBytes);

      await assert.rejects(
        async () => {
          await contract.circuits.verify_supplier_eligibility(
            ctx,
            subjectBytesB,
            NOW_SEC,
            challengeBytes
          );
        },
        /Credential expired/
      );
    });

    it("circuit assertion rejects unauthorized issuer witness (Supplier C)", async () => {
      const credC = JSON.parse(readFileSync(resolve(CREDENTIALS_DIR, "supplier-c.json"), "utf8"));
      const subjectBytesC = uuidToBytes32(credC.subject_id);
      const credIdBytes = new Uint8Array(32);
      const challengeBytes = new Uint8Array(32).fill(0xcc);

      const witnessC = {
        subject_id: subjectBytesC,
        credential_id: credIdBytes,
        issue_date: BigInt(credC.issue_timestamp),
        expiry_date: BigInt(credC.expiry_timestamp),
      };

      // Supplier C witness provides unauthorized issuer commitment
      const contract = setupContract(witnessC, unauthorizedIssuerBytes);
      const ctx = await createExecutionContext(contract, allowlistedIssuerBytes);

      await assert.rejects(
        async () => {
          await contract.circuits.verify_supplier_eligibility(
            ctx,
            subjectBytesC,
            NOW_SEC,
            challengeBytes
          );
        },
        /Issuer mismatch/
      );
    });
  });
});
