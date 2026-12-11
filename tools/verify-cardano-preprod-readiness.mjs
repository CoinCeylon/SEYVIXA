#!/usr/bin/env node
// tools/verify-cardano-preprod-readiness.mjs
// Read-only, zero-secret pre-flight verifier for Cardano Preprod (DV4), Receipt Signing Key custody,
// and Midnight Preview Level 1/2 readiness. Never signs or submits transactions and never prints secrets.

import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

const root = process.cwd();
const isSet = (name) => {
  const v = process.env[name]?.trim();
  return Boolean(v && !/^(REPLACE_ME|fake-|change-me|replace me)/i.test(v));
};

async function checkBlockfrost() {
  if (!isSet("BLOCKFROST_PROJECT_ID")) {
    return { status: "CONFIGURATION_REQUIRED", detail: "BLOCKFROST_PROJECT_ID is unset or placeholder" };
  }
  if (/^mainnet/i.test(process.env.BLOCKFROST_PROJECT_ID.trim())) {
    return { status: "BLOCKED", detail: "Refusing mainnet BLOCKFROST_PROJECT_ID (Preprod testnet only)" };
  }
  const network = (process.env.CARDANO_NETWORK || "preprod").toLowerCase();
  if (network !== "preprod") {
    return { status: "BLOCKED", detail: `Refusing non-preprod CARDANO_NETWORK=${network} (testnets only)` };
  }
  try {
    const res = await fetch("https://cardano-preprod.blockfrost.io/api/v0/blocks/latest", {
      headers: { project_id: process.env.BLOCKFROST_PROJECT_ID.trim() },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { status: "UNREACHABLE", detail: `HTTP ${res.status}` };
    const latest = await res.json();
    return {
      status: "EXTERNALLY_VERIFIED",
      network: "preprod",
      latest_block_height: latest.height ?? null,
      epoch: latest.epoch ?? null,
    };
  } catch (err) {
    return { status: "UNREACHABLE", detail: err instanceof Error ? err.message : String(err) };
  }
}

function checkValidatorArtifact() {
  const blueprintPath = resolve(root, "contracts/cardano/plutus.json");
  if (!existsSync(blueprintPath)) {
    return { status: "MISSING", detail: "contracts/cardano/plutus.json not found" };
  }
  try {
    const parsed = JSON.parse(readFileSync(blueprintPath, "utf8"));
    const validators = Array.isArray(parsed.validators) ? parsed.validators : [];
    const escrow = validators.find((v) => typeof v.title === "string" && v.title.toLowerCase().includes("escrow"));
    return {
      status: escrow ? "READY" : "MISSING",
      plutus_version: parsed.preamble?.plutusVersion ?? "unknown",
      validator_title: escrow?.title ?? null,
      validator_hash: escrow?.hash ?? null,
    };
  } catch (err) {
    return { status: "ERROR", detail: err instanceof Error ? err.message : String(err) };
  }
}

function checkReceiptSigningKey() {
  const pubPath = resolve(root, "keys/receipt-signing-public.json");
  if (!existsSync(pubPath)) {
    return { status: "MISSING", detail: "keys/receipt-signing-public.json not found" };
  }
  const pubJson = JSON.parse(readFileSync(pubPath, "utf8"));
  const expectedFingerprint = pubJson.fingerprint;
  if (!isSet("RECEIPT_SIGNING_PRIVATE_KEY")) {
    return {
      status: "CONFIGURATION_REQUIRED",
      published_fingerprint: expectedFingerprint,
      detail: "RECEIPT_SIGNING_PRIVATE_KEY unset in environment",
    };
  }
  try {
    const der = Buffer.from(process.env.RECEIPT_SIGNING_PRIVATE_KEY.trim(), "base64url");
    const priv = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
    const pubDer = createPublicKey(priv).export({ format: "der", type: "spki" });
    // Ed25519 SPKI DER is 12-byte prefix + 32-byte raw public key
    const rawPub = pubDer.subarray(pubDer.length - 32);
    const derivedFingerprint = createHash("sha256").update(rawPub).digest("hex");
    return {
      status: derivedFingerprint === expectedFingerprint ? "READY" : "MISMATCH",
      published_fingerprint: expectedFingerprint,
      matches_published_public_key: derivedFingerprint === expectedFingerprint,
    };
  } catch (err) {
    return {
      status: "INVALID_KEY",
      published_fingerprint: expectedFingerprint,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkDatabaseReadiness() {
  if (!isSet("DATABASE_URL")) {
    return { status: "CONFIGURATION_REQUIRED", detail: "DATABASE_URL is unset" };
  }
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    const migs = await client.query("SELECT count(*)::int AS cnt FROM schema_migrations");
    const users = await client.query(
      "SELECT count(*)::int AS total, count(owner_address)::int AS registered_wallets FROM users",
    );
    const suppliers = await client.query(
      "SELECT count(*)::int AS total, count(payee_address)::int AS with_payee_address FROM suppliers",
    );
    const registeredWallets = users.rows[0].registered_wallets;
    const supplierPayees = suppliers.rows[0].with_payee_address;
    const readyForLiveEscrow = registeredWallets > 0 && supplierPayees > 0;
    return {
      status: readyForLiveEscrow ? "READY" : "HUMAN_ACTION_REQUIRED",
      applied_migrations: migs.rows[0].cnt,
      users_total: users.rows[0].total,
      registered_owner_wallets: registeredWallets,
      suppliers_total: suppliers.rows[0].total,
      suppliers_with_payee_address: supplierPayees,
      next_human_action: readyForLiveEscrow
        ? null
        : "Run `node tools/register-wallet.mjs` with Lace on Preprod and assign Preprod `payee_address` to target supplier(s).",
    };
  } catch (err) {
    return { status: "UNREACHABLE", detail: err instanceof Error ? err.message : String(err) };
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function checkMidnightReadiness() {
  const indexerUrl =
    process.env.MIDNIGHT_INDEXER_URL?.trim() || "https://indexer.preview.midnight.network/api/v4/graphql";
  const contractConfigured = isSet("MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS");
  let indexerHttp = null;
  try {
    const res = await fetch(indexerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "{ __typename }" }),
      signal: AbortSignal.timeout(10000),
    });
    indexerHttp = res.status;
  } catch {
    indexerHttp = "UNREACHABLE";
  }
  const liveLevel1Ready = contractConfigured && indexerHttp === 200;
  return {
    status: liveLevel1Ready ? "LEVEL_1_CONFIGURED" : "LEVEL_2_SIMULATED_FALLBACK",
    indexer_http: indexerHttp,
    contract_address_configured: contractConfigured,
    honest_label: liveLevel1Ready
      ? "LEVEL 1 — Midnight Preview verified (requires confirmed Preview proof tx)"
      : "LEVEL 2 — Simulated verification (Midnight toolchain demo; supplier eligibility is simulated)",
  };
}

const report = {
  generated_at: new Date().toISOString(),
  cardano_preprod_blockfrost: await checkBlockfrost(),
  aiken_escrow_validator: checkValidatorArtifact(),
  receipt_signing_key: checkReceiptSigningKey(),
  database_wallet_and_supplier_state: await checkDatabaseReadiness(),
  midnight_preview: await checkMidnightReadiness(),
};

console.log(JSON.stringify(report, null, 2));
