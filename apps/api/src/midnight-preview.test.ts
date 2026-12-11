// Midnight Preview Supplier Eligibility Verification Security Suite (MN-01..MN-07)
// Real PostgreSQL (rolled back per test) + real Fastify gateway + controlled Midnight Preview GraphQL indexer mock.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { MIDNIGHT_LEVEL_1_UI_LABEL, MIDNIGHT_LEVEL_2_UI_LABEL } from "@seyvixa/shared";
import { buildApp, type AppOptions } from "./app.ts";
import {
  ALLOWLISTED_ISSUER_REF,
  createMidnightPreviewVerifier,
  type MidnightProofVerifier,
} from "./supplier-verify.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL must be set to run midnight-preview.test.ts");

const OWNER_LOGIN = { login: "midnight-owner@seyvixa.test", password: "midnight-test-password-123" };
const KEY = "midnight-preview-test-integrity-key-0123456789abcdef";
const T0 = new Date("2026-12-08T17:00:00.000Z");
const CONTRACT_ADDR = "0200a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccdd";
const WRONG_CONTRACT_ADDR = "0200ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
const TX_HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let procurementId: string;
let otherProcurementId: string;
let supplierId: string;
let otherSupplierId: string;

const insertId = async (sql: string, values: unknown[] = []): Promise<string> =>
  (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('MN Owner', 'owner') RETURNING id");
  supplierId = await insertId("INSERT INTO suppliers (name) VALUES ('Ceylon Eco Supplies') RETURNING id");
  otherSupplierId = await insertId("INSERT INTO suppliers (name) VALUES ('Other Supplier') RETURNING id");
  procurementId = await insertId(
    "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, '100 guest kits', 120000.00, 'open') RETURNING id",
    [ownerId],
  );
  otherProcurementId = await insertId(
    "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Other procurement', 80000.00, 'open') RETURNING id",
    [ownerId],
  );
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

const app = (extra: Partial<AppOptions> = {}) =>
  buildApp({
    db,
    ownerLogin: OWNER_LOGIN,
    ownerId,
    integrityKey: KEY,
    logger: false,
    now: () => T0,
    ...extra,
  });

async function loginOwner(server: ReturnType<typeof app>) {
  const res = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  assert.equal(res.statusCode, 200);
  return { cookie: (res.headers["set-cookie"] as string).split(";")[0]! };
}

async function requestChallenge(server: ReturnType<typeof app>, headers: { cookie: string }, procId = procurementId, supId = supplierId) {
  const res = await server.inject({
    method: "POST",
    url: `/api/suppliers/${supId}/verify`,
    headers,
    payload: { procurement_id: procId },
  });
  assert.equal(res.statusCode, 200);
  return res.json() as { challenge_id: string; challenge_nonce: string };
}

describe("Midnight Preview Supplier Eligibility Verification Security Suite (MN-01..MN-07)", () => {
  test("MN-01: verifies genuine Level 1 Preview proof, persists append-only evidence, and surfaces on GET /api/procurements/:id", async () => {
    const verifier: MidnightProofVerifier = createMidnightPreviewVerifier({
      indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
      contractAddress: CONTRACT_ADDR,
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { variables?: { hash?: string } };
        assert.equal(body.variables?.hash, TX_HASH);
        return new Response(
          JSON.stringify({
            data: {
              transactions: [
                {
                  hash: TX_HASH,
                  contractActions: [
                    {
                      address: CONTRACT_ADDR,
                      state: {
                        last_verified_supplier: Buffer.from(supplierId, "utf8").toString("hex"),
                        last_challenge_nonce: currentNonce,
                      },
                    },
                  ],
                },
              ],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    let currentNonce = "";
    const server = app({ midnightVerifier: verifier });
    const headers = await loginOwner(server);
    const ch = await requestChallenge(server, headers);
    currentNonce = ch.challenge_nonce;

    const verifyRes = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: {
        procurement_id: procurementId,
        challenge_id: ch.challenge_id,
        proof: {
          tx_hash: TX_HASH,
          issuer_ref: ALLOWLISTED_ISSUER_REF,
          expiry_date: "2027-06-01T00:00:00.000Z",
        },
      },
    });
    assert.equal(verifyRes.statusCode, 200);
    const data = verifyRes.json();
    assert.equal(data.valid, true);
    assert.equal(data.verification_level, 1);
    assert.equal(data.verification_level_label, MIDNIGHT_LEVEL_1_UI_LABEL);
    assert.equal(data.verification_mode, "midnight_preview_zk");
    assert.equal(data.midnight_tx_hash, TX_HASH);
    assert.equal(data.contract_address, CONTRACT_ADDR);

    // Persisted in append-only midnight_verifications and exposed on GET /api/procurements/:id
    const detail = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(detail.statusCode, 200);
    const verifs = detail.json().midnight_verifications;
    assert.equal(verifs.length, 1);
    assert.equal(verifs[0].verification_level, 1);
    assert.equal(verifs[0].verification_level_label, MIDNIGHT_LEVEL_1_UI_LABEL);
    assert.equal(verifs[0].preview_tx_hash, TX_HASH);
    assert.equal(verifs[0].contract_address, CONTRACT_ADDR);
    assert.equal(verifs[0].supplier_name, "Ceylon Eco Supplies");

    // Append-only DB trigger blocks UPDATE/DELETE
    await assert.rejects(
      () => db.query("UPDATE midnight_verifications SET valid = false WHERE id = $1", [verifs[0].id]),
      /append-only/,
    );
  });

  test("MN-02 & MN-03: rejects boolean verified=true spoof, malformed proof, expired credential, and wrong issuer", async () => {
    const verifier = createMidnightPreviewVerifier({
      indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
      contractAddress: CONTRACT_ADDR,
      fetch: async () => new Response("{}", { status: 200 }),
    });
    const server = app({ midnightVerifier: verifier });
    const headers = await loginOwner(server);

    // Boolean verified=true spoof without cryptographic tx_hash
    const ch1 = await requestChallenge(server, headers);
    const spoofRes = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: { procurement_id: procurementId, challenge_id: ch1.challenge_id, proof: { verified: true } },
    });
    assert.equal(spoofRes.statusCode, 200);
    assert.equal(spoofRes.json().valid, false);
    assert.match(spoofRes.json().reason, /64-hex tx_hash/i);
    // A failed check never carries the Level 1 label.
    assert.equal(spoofRes.json().verification_level, 2);
    assert.equal(spoofRes.json().verification_level_label, MIDNIGHT_LEVEL_2_UI_LABEL);

    // Expired credential
    const ch2 = await requestChallenge(server, headers);
    const expRes = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: {
        procurement_id: procurementId,
        challenge_id: ch2.challenge_id,
        proof: { tx_hash: TX_HASH, issuer_ref: ALLOWLISTED_ISSUER_REF, expiry_date: "2026-01-01T00:00:00.000Z" },
      },
    });
    assert.equal(expRes.statusCode, 200);
    assert.equal(expRes.json().valid, false);
    assert.match(expRes.json().reason, /expired/i);

    // Wrong issuer
    const ch3 = await requestChallenge(server, headers);
    const issuerRes = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: {
        procurement_id: procurementId,
        challenge_id: ch3.challenge_id,
        proof: { tx_hash: TX_HASH, issuer_ref: "Rogue Registry" },
      },
    });
    assert.equal(issuerRes.statusCode, 200);
    assert.equal(issuerRes.json().valid, false);
    assert.match(issuerRes.json().reason, /Issuer mismatch/i);
  });

  test("MN-04: rejects mismatched supplier, cross-procurement replay, and challenge reuse", async () => {
    const server = app();
    const headers = await loginOwner(server);
    const ch = await requestChallenge(server, headers);

    // Mismatched supplier
    const wrongSup = await server.inject({
      method: "POST",
      url: `/api/suppliers/${otherSupplierId}/verify`,
      headers,
      payload: { procurement_id: procurementId, challenge_id: ch.challenge_id, proof: { verified: true } },
    });
    assert.equal(wrongSup.statusCode, 400);
    assert.match(wrongSup.json().error, /SUPPLIER_MISMATCH/);

    // Cross-procurement replay
    const wrongProc = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: { procurement_id: otherProcurementId, challenge_id: ch.challenge_id, proof: { verified: true } },
    });
    assert.equal(wrongProc.statusCode, 400);
    assert.match(wrongProc.json().error, /PROCUREMENT_MISMATCH/);

    // First legitimate consumption (Level 2 simulated)
    const okRes = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: {
        procurement_id: procurementId,
        challenge_id: ch.challenge_id,
        proof: {
          subject_id: supplierId,
          issuer_ref: ALLOWLISTED_ISSUER_REF,
          expiry_date: "2027-01-01T00:00:00.000Z",
          challenge_nonce: ch.challenge_nonce,
        },
      },
    });
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.json().valid, true);
    assert.equal(okRes.json().verification_level, 2);
    assert.equal(okRes.json().verification_level_label, MIDNIGHT_LEVEL_2_UI_LABEL);

    // Replay same challenge -> CHALLENGE_ALREADY_USED
    const replay = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: {
        procurement_id: procurementId,
        challenge_id: ch.challenge_id,
        proof: {
          subject_id: supplierId,
          issuer_ref: ALLOWLISTED_ISSUER_REF,
          expiry_date: "2027-01-01T00:00:00.000Z",
          challenge_nonce: ch.challenge_nonce,
        },
      },
    });
    assert.equal(replay.statusCode, 400);
    assert.match(replay.json().error, /CHALLENGE_ALREADY_USED/);
  });

  test("MN-05 & MN-06: rejects wrong contract address and fails closed on unavailable or timed-out Preview indexer", async () => {
    // Wrong contract address
    const wrongContractVerifier = createMidnightPreviewVerifier({
      indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
      contractAddress: CONTRACT_ADDR,
      fetch: async () =>
        new Response(
          JSON.stringify({
            data: { transactions: [{ hash: TX_HASH, contractActions: [{ address: WRONG_CONTRACT_ADDR, state: {} }] }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const s1 = app({ midnightVerifier: wrongContractVerifier });
    const h1 = await loginOwner(s1);
    const ch1 = await requestChallenge(s1, h1);
    const r1 = await s1.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers: h1,
      payload: { procurement_id: procurementId, challenge_id: ch1.challenge_id, proof: { tx_hash: TX_HASH } },
    });
    assert.equal(r1.json().valid, false);
    assert.match(r1.json().reason, /does not target the configured eligibility contract/i);

    // Unavailable indexer (HTTP 503)
    const downVerifier = createMidnightPreviewVerifier({
      indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
      contractAddress: CONTRACT_ADDR,
      fetch: async () => new Response("Service Unavailable", { status: 503 }),
    });
    const s2 = app({ midnightVerifier: downVerifier });
    const h2 = await loginOwner(s2);
    const ch2 = await requestChallenge(s2, h2);
    const r2 = await s2.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers: h2,
      payload: { procurement_id: procurementId, challenge_id: ch2.challenge_id, proof: { tx_hash: TX_HASH } },
    });
    assert.equal(r2.json().valid, false);
    assert.match(r2.json().reason, /HTTP 503/);

    // Timed-out indexer
    const timeoutVerifier = createMidnightPreviewVerifier({
      indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
      contractAddress: CONTRACT_ADDR,
      timeoutMs: 25,
      fetch: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    });
    const s3 = app({ midnightVerifier: timeoutVerifier });
    const h3 = await loginOwner(s3);
    const ch3 = await requestChallenge(s3, h3);
    const r3 = await s3.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers: h3,
      payload: { procurement_id: procurementId, challenge_id: ch3.challenge_id, proof: { tx_hash: TX_HASH } },
    });
    assert.equal(r3.json().valid, false);
    assert.match(r3.json().reason, /timed out/i);
  });

  test("MN-07: midnightRequireLivePreview fails closed when Preview verifier is not configured", async () => {
    const server = app({ midnightRequireLivePreview: true });
    const headers = await loginOwner(server);
    const ch = await requestChallenge(server, headers);
    const res = await server.inject({
      method: "POST",
      url: `/api/suppliers/${supplierId}/verify`,
      headers,
      payload: {
        procurement_id: procurementId,
        challenge_id: ch.challenge_id,
        proof: {
          subject_id: supplierId,
          issuer_ref: ALLOWLISTED_ISSUER_REF,
          expiry_date: "2027-01-01T00:00:00.000Z",
          challenge_nonce: ch.challenge_nonce,
        },
      },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().valid, false);
    assert.match(res.json().reason, /MIDNIGHT_PREVIEW_UNAVAILABLE/);
  });
});
