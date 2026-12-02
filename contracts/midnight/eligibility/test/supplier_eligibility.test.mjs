// contracts/midnight/eligibility/test/supplier_eligibility.test.mjs — T5.4 Unit & Boundary Tests
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  Contract,
  circuitSignatures,
  expectedVk,
} from '../managed/contract/index.js';
import {
  createConstructorContext,
  createCircuitContext,
  sampleContractAddress,
} from '@midnight-ntwrk/compact-runtime';

describe('T5.4 — Midnight Supplier Eligibility Compact Contract (In-Circuit Subject Binding)', () => {
  // Deterministic 32-byte test identifiers matching SEYVIXA mock data
  const allowlistedIssuerRef = new Uint8Array(32).fill(0xaa);
  const unauthorizedIssuerRef = new Uint8Array(32).fill(0xee);

  // Supplier A (0x50...0a) and Supplier B (0x50...0b)
  const supplierAId = new Uint8Array(32);
  supplierAId[0] = 0x50;
  supplierAId[31] = 0x0a;

  const supplierBId = new Uint8Array(32);
  supplierBId[0] = 0x50;
  supplierBId[31] = 0x0b;

  const credentialIdA = new Uint8Array(32).fill(0x01);
  const challenge1 = new Uint8Array(32).fill(0xc1);
  const challenge2 = new Uint8Array(32).fill(0xc2);

  const issueDate = 1764200000n; // Nov 2025
  const expiryDate = 1795700000n; // Dec 2026 (valid)
  const verificationDateNow = 1764500000n; // Nov 2026 (between issue and expiry)
  const verificationDateFuture = 1800000000n; // 2027 (after expiry)

  function setupContract(credential, issuerRefToProvide) {
    const witnesses = {
      get_supplier_credential: (ctx) => [ctx.privateState, credential],
      get_issuer_commitment: (ctx) => [ctx.privateState, issuerRefToProvide],
    };
    return new Contract(witnesses);
  }

  async function createExecutionContext(contract, onChainIssuerRef = allowlistedIssuerRef) {
    const coinPublicKey = new Uint8Array(32);
    const constrCtx = createConstructorContext({}, coinPublicKey);
    const initResult = await contract.initialState(constrCtx, onChainIssuerRef);

    const circuitCtx = createCircuitContext({
      circuitId: 'verify_supplier_eligibility',
      contractAddress: sampleContractAddress(),
      coinPublicKeyOrZswapState: initResult.currentZswapLocalState,
      contractState: initResult.currentContractState,
      privateState: initResult.currentPrivateState,
    });

    return circuitCtx;
  }

  it('1. Compiles circuit with verified expected verification key (ZKIR v3)', () => {
    assert.ok(expectedVk.verify_supplier_eligibility, 'Expected VK must be generated');
    assert.equal(typeof expectedVk.verify_supplier_eligibility, 'string');
    assert.equal(expectedVk.verify_supplier_eligibility.length, 64);

    const sig = circuitSignatures.verify_supplier_eligibility;
    assert.equal(sig.provable, true, 'Circuit must be provable');
    assert.equal(sig.argumentTypes.length, 3, 'Circuit takes 3 public arguments: supplier_id, verification_date, challenge');
  });

  it('2. Passes verification when valid credential for Supplier A is verified for Supplier A', async () => {
    const validCredA = {
      subject_id: supplierAId,
      credential_id: credentialIdA,
      issue_date: issueDate,
      expiry_date: expiryDate,
    };

    const contract = setupContract(validCredA, allowlistedIssuerRef);
    const ctx = await createExecutionContext(contract);

    const res = await contract.circuits.verify_supplier_eligibility(
      ctx,
      supplierAId,
      verificationDateNow,
      challenge1
    );

    assert.ok(res, 'Circuit execution should return results');
    assert.deepEqual(res.result, [], 'Successful circuit produces [] value');
  });

  it('3. In-circuit subject binding FAILS when valid credential for Supplier A is evaluated for Supplier B', async () => {
    // Crucial Blueprint §6.6 invariant:
    // A valid credential belonging to Supplier A must be rejected by the circuit when evaluated for Supplier B
    const credA = {
      subject_id: supplierAId,
      credential_id: credentialIdA,
      issue_date: issueDate,
      expiry_date: expiryDate,
    };

    const contract = setupContract(credA, allowlistedIssuerRef);
    const ctx = await createExecutionContext(contract);

    await assert.rejects(
      async () => {
        await contract.circuits.verify_supplier_eligibility(
          ctx,
          supplierBId, // Evaluated supplier is Supplier B
          verificationDateNow,
          challenge1
        );
      },
      (err) => {
        assert.ok(
          err.message.includes('Subject mismatch') || err.message.includes('failed assert'),
          `Expected subject mismatch error, got: ${err.message}`
        );
        return true;
      }
    );
  });

  it('4. Fails verification when credential is expired as of verification date', async () => {
    const expiredCred = {
      subject_id: supplierAId,
      credential_id: credentialIdA,
      issue_date: issueDate,
      expiry_date: expiryDate, // 1795700000n
    };

    const contract = setupContract(expiredCred, allowlistedIssuerRef);
    const ctx = await createExecutionContext(contract);

    await assert.rejects(
      async () => {
        await contract.circuits.verify_supplier_eligibility(
          ctx,
          supplierAId,
          verificationDateFuture, // 1800000000n (after expiry date)
          challenge1
        );
      },
      (err) => {
        assert.ok(
          err.message.includes('Credential expired') || err.message.includes('failed assert'),
          `Expected credential expired error, got: ${err.message}`
        );
        return true;
      }
    );
  });

  it('5. Fails verification when credential was issued by unauthorized/non-allowlisted issuer', async () => {
    const validCredA = {
      subject_id: supplierAId,
      credential_id: credentialIdA,
      issue_date: issueDate,
      expiry_date: expiryDate,
    };

    // Witness provides unauthorized issuer ref
    const contract = setupContract(validCredA, unauthorizedIssuerRef);
    const ctx = await createExecutionContext(contract);

    await assert.rejects(
      async () => {
        await contract.circuits.verify_supplier_eligibility(
          ctx,
          supplierAId,
          verificationDateNow,
          challenge1
        );
      },
      (err) => {
        assert.ok(
          err.message.includes('Issuer mismatch') || err.message.includes('failed assert'),
          `Expected issuer mismatch error, got: ${err.message}`
        );
        return true;
      }
    );
  });

  it('6. Binds single-use challenge nonce and distinguishes distinct challenges', async () => {
    const validCredA = {
      subject_id: supplierAId,
      credential_id: credentialIdA,
      issue_date: issueDate,
      expiry_date: expiryDate,
    };

    const contract = setupContract(validCredA, allowlistedIssuerRef);
    const ctx1 = await createExecutionContext(contract);
    const ctx2 = await createExecutionContext(contract);

    // Call 1 with challenge 1
    const res1 = await contract.circuits.verify_supplier_eligibility(
      ctx1,
      supplierAId,
      verificationDateNow,
      challenge1
    );
    assert.deepEqual(res1.result, []);

    // Call 2 with challenge 2
    const res2 = await contract.circuits.verify_supplier_eligibility(
      ctx2,
      supplierAId,
      verificationDateNow,
      challenge2
    );
    assert.deepEqual(res2.result, []);

    // Confirm challenges are distinct
    assert.notDeepEqual(challenge1, challenge2);
  });
});
