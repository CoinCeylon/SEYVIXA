#!/usr/bin/env node
// contracts/midnight/scripts/seed-credentials.mjs — T5.6 Midnight Issuer Seed Tool
// Blueprint §6.6, §11, §13; SEED_SPEC §6; Guide §4.3, §6.2 (T5.6)
//
// Generates simulated supplier credential files under contracts/midnight/demo-credentials/
// for the three mock suppliers defined in SEED_SPEC §3.4:
//   - Supplier A: Valid unexpired credential from allowlisted issuer.
//   - Supplier B: Expired credential from allowlisted issuer (expired Jan 2025).
//   - Supplier C: Credential from a non-allowlisted rogue issuer.
//
// Verification passes ONLY for Supplier A (T5.6 acceptance criterion).

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, "../../..");
export const CREDENTIALS_DIR = resolve(__dirname, "../demo-credentials");

// Core Constants
export const ALLOWLISTED_ISSUER_REF = "SEYVIXA Demo Supplier Registry (simulated)";
export const UNAUTHORIZED_ISSUER_REF = "Rogue Supplier Registry (simulated)";
export const CREDENTIAL_TYPE = "Registered Supplier (simulated)";
export const MIDNIGHT_FALLBACK_LABEL = "Midnight eligibility proof (simulated issuer)";

// Mock Suppliers from SEED_SPEC §3.4
export const SUPPLIER_SPECS = {
  a: {
    letter: "A",
    id: "50000000-0000-4000-8000-00000000000a",
    name: "Supplier A",
    credentialId: "cred_5000000000004000800000000000000a",
    issuer: ALLOWLISTED_ISSUER_REF,
    issuerRef: ALLOWLISTED_ISSUER_REF,
    issueDate: "2025-11-01T00:00:00.000Z",
    expiryDate: "2027-12-31T23:59:59.000Z",
    status: "valid",
    expectedVerification: true,
    description: "Valid credential for Supplier A issued by allowlisted registry, unexpired.",
  },
  b: {
    letter: "B",
    id: "50000000-0000-4000-8000-00000000000b",
    name: "Supplier B",
    credentialId: "cred_5000000000004000800000000000000b",
    issuer: ALLOWLISTED_ISSUER_REF,
    issuerRef: ALLOWLISTED_ISSUER_REF,
    issueDate: "2024-01-01T00:00:00.000Z",
    expiryDate: "2025-01-01T00:00:00.000Z", // Expired
    status: "expired",
    expectedVerification: false,
    expectedFailureReason: "Credential expired",
    description: "Expired credential for Supplier B issued by allowlisted registry (expired Jan 2025).",
  },
  c: {
    letter: "C",
    id: "50000000-0000-4000-8000-00000000000c",
    name: "Supplier C",
    credentialId: "cred_5000000000004000800000000000000c",
    issuer: UNAUTHORIZED_ISSUER_REF,
    issuerRef: UNAUTHORIZED_ISSUER_REF,
    issueDate: "2026-01-01T00:00:00.000Z",
    expiryDate: "2027-12-31T23:59:59.000Z",
    status: "unauthorized_issuer",
    expectedVerification: false,
    expectedFailureReason: "Issuer mismatch",
    description: "Credential for Supplier C issued by non-allowlisted registry (fails issuer check).",
  },
};

/**
 * Computes deterministic SHA-256 leaf commitment over the credential fields
 * leaf = SHA256(subject_id || credential_id || issue_timestamp || expiry_timestamp || issuer_ref)
 */
export function computeCredentialLeaf(subjectId, credentialId, issueDate, expiryDate, issuerRef) {
  const issueSec = Math.floor(new Date(issueDate).getTime() / 1000);
  const expirySec = Math.floor(new Date(expiryDate).getTime() / 1000);
  const canonicalPayload = [
    subjectId.toLowerCase(),
    credentialId,
    issueSec.toString(),
    expirySec.toString(),
    issuerRef,
  ].join("|");

  return createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
}

/**
 * Encodes a UUID string into a 32-byte Uint8Array for Compact contract circuit bindings
 */
export function uuidToBytes32(uuid) {
  const cleanHex = uuid.replace(/-/g, "").toLowerCase();
  const bytes = new Uint8Array(32);
  // Parse 16 bytes of UUID
  for (let i = 0; i < 16 && i * 2 < cleanHex.length; i++) {
    bytes[i] = parseInt(cleanHex.substr(i * 2, 2), 16);
  }
  return bytes;
}

/**
 * Creates a proof payload formatted for POST /api/suppliers/:id/verify
 */
export function createProofPayload(credential, challengeNonce = "") {
  return {
    subject_id: credential.subject_id,
    credential_id: credential.credential_id,
    issuer_ref: credential.issuer_ref,
    issue_date: credential.issue_date,
    expiry_date: credential.expiry_date,
    challenge_nonce: challengeNonce,
    leaf_hash: credential.leaf_hash,
  };
}

/**
 * Builds the full credential record for a supplier specification
 */
export function buildCredentialRecord(spec) {
  const issueTimestamp = Math.floor(new Date(spec.issueDate).getTime() / 1000);
  const expiryTimestamp = Math.floor(new Date(spec.expiryDate).getTime() / 1000);
  const leafHash = computeCredentialLeaf(
    spec.id,
    spec.credentialId,
    spec.issueDate,
    spec.expiryDate,
    spec.issuerRef
  );

  return {
    credential_type: CREDENTIAL_TYPE,
    subject_id: spec.id,
    supplier_name: spec.name,
    credential_id: spec.credentialId,
    issuer: spec.issuer,
    issuer_ref: spec.issuerRef,
    issue_date: spec.issueDate,
    issue_timestamp: issueTimestamp,
    expiry_date: spec.expiryDate,
    expiry_timestamp: expiryTimestamp,
    leaf_hash: leafHash,
    status: spec.status,
    expected_verification: spec.expectedVerification,
    description: spec.description,
    sample_proof: {
      subject_id: spec.id,
      credential_id: spec.credentialId,
      issuer_ref: spec.issuerRef,
      expiry_date: spec.expiryDate,
      leaf_hash: leafHash,
    },
  };
}

/**
 * Generates all three credential files and the index manifest under demo-credentials/
 */
export function issueAllCredentials(outputDir = CREDENTIALS_DIR) {
  mkdirSync(outputDir, { recursive: true });

  const generated = {};
  const manifestItems = [];

  for (const [key, spec] of Object.entries(SUPPLIER_SPECS)) {
    const cred = buildCredentialRecord(spec);
    const fileName = `supplier-${key}.json`;
    const filePath = resolve(outputDir, fileName);

    writeFileSync(filePath, JSON.stringify(cred, null, 2) + "\n", "utf8");
    generated[key] = { cred, filePath };

    manifestItems.push({
      supplier_letter: spec.letter,
      supplier_name: spec.name,
      supplier_id: spec.id,
      credential_file: fileName,
      status: spec.status,
      expected_verification: spec.expectedVerification,
      issuer: spec.issuer,
      expiry_date: spec.expiryDate,
    });
  }

  // Write index.json manifest
  const manifest = {
    title: "SEYVIXA Midnight Simulated Supplier Credentials Manifest",
    purpose: "Prototype demo credentials for Midnight supplier eligibility verification (T5.6, Blueprint §6.6)",
    allowlisted_issuer_ref: ALLOWLISTED_ISSUER_REF,
    fallback_label: MIDNIGHT_FALLBACK_LABEL,
    generated_at: new Date().toISOString(),
    suppliers: manifestItems,
  };

  const manifestPath = resolve(outputDir, "index.json");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  return {
    credentials: generated,
    manifest,
    manifestPath,
    outputDir,
  };
}

// CLI Execution
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  console.log("=== SEYVIXA T5.6 — Midnight Issuer Seed Tool ===");
  console.log(`Writing credentials to: ${CREDENTIALS_DIR}`);

  const res = issueAllCredentials();
  console.log(`\nGenerated ${Object.keys(res.credentials).length} supplier credentials:`);
  for (const item of res.manifest.suppliers) {
    const badge = item.expected_verification ? "PASS (Eligible)" : "FAIL (Ineligible)";
    console.log(` - Supplier ${item.supplier_letter} (${item.supplier_id}): ${item.status} -> ${badge}`);
  }
  console.log(`Manifest written to: ${res.manifestPath}`);
  console.log("Verification passes only for Supplier A per T5.6 acceptance criterion.\n");
}
