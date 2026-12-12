// apps/api/src/supplier-verify.test.ts — Unit and route tests for T5.5 POST /api/suppliers/:id/verify
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALLOWLISTED_ISSUER_REF,
  MIDNIGHT_FALLBACK_LABEL,
  MIDNIGHT_LEVEL_1_LABEL,
  MIDNIGHT_LEVEL_2_LABEL,
  createMidnightPreviewVerifier,
  issueChallenge,
  verifyProof,
} from "./supplier-verify.ts";
import { buildApp } from "./app.ts";
import type { Queryable } from "./agent-auth.ts";

describe("T5.5 — Midnight Supplier Verification Service & Replay Protection", () => {
  const OWNER_ID = "10000000-0000-4000-8000-000000000001";
  const OTHER_OWNER_ID = "10000000-0000-4000-8000-000000000002";
  const PROCUREMENT_ID = "40000000-0000-4000-8000-000000000001";
  const SUPPLIER_A_ID = "50000000-0000-4000-8000-00000000000a";
  const SUPPLIER_B_ID = "50000000-0000-4000-8000-00000000000b";

  const NOW = new Date("2026-11-30T10:00:00.000Z");

  // In-memory mock database conforming to Queryable
  function createMockDb() {
    const users = new Map<string, { id: string; name: string; role: string }>();
    users.set(OWNER_ID, { id: OWNER_ID, name: "Owner A", role: "owner" });

    const procurements = new Map<string, { id: string; owner_id: string }>();
    procurements.set(PROCUREMENT_ID, { id: PROCUREMENT_ID, owner_id: OWNER_ID });

    const suppliers = new Set<string>([SUPPLIER_A_ID, SUPPLIER_B_ID]);

    const challenges = new Map<
      string,
      {
        id: string;
        purpose: string;
        owner_id: string;
        procurement_id: string;
        supplier_id: string;
        nonce: string;
        expires_at: Date;
        used_at: Date | null;
      }
    >();

    const policyEvents: Array<{ action: string; decision: string; reason_code: string; resource: string }> = [];

    let challengeCounter = 1;

    const db: Queryable = {
      query: async (sql: string, params: unknown[] = []) => {
        // user query
        if (sql.includes("FROM users WHERE id = $1")) {
          const [uId] = params as [string];
          const u = users.get(uId);
          return { rows: u ? [{ ...u }] : [] };
        }

        // 1. getOwnedProcurement
        if (sql.includes("FROM procurements") && sql.includes("WHERE id = $1 AND owner_id = $2")) {
          const [procId, ownerId] = params as [string, string];
          const proc = procurements.get(procId);
          if (proc && proc.owner_id === ownerId) {
            return { rows: [{ id: proc.id, owner_id: proc.owner_id, budget: "120000.00", status: "OPEN" }] };
          }
          return { rows: [] };
        }

        // 2. supplierExists
        if (sql.includes("FROM suppliers WHERE id = $1")) {
          const [supId] = params as [string];
          if (suppliers.has(supId)) {
            return { rows: [{ id: supId, name: "Supplier" }] };
          }
          return { rows: [] };
        }

        // 3. insertMidnightChallenge
        if (sql.includes("INSERT INTO challenges")) {
          const [ownerId, procId, supId, nonce, expiresAt] = params as [string, string, string, string, Date];
          const id = `c0000000-0000-4000-8000-${String(challengeCounter++).padStart(12, "0")}`;
          const record = {
            id,
            purpose: "midnight_proof",
            owner_id: ownerId,
            procurement_id: procId,
            supplier_id: supId,
            nonce,
            expires_at: expiresAt,
            used_at: null,
          };
          challenges.set(id, record);
          return { rows: [{ id }] };
        }

        // 4. findMidnightChallenge
        if (sql.includes("SELECT id, nonce, procurement_id, supplier_id, expires_at, used_at FROM challenges")) {
          const [cId, ownerId] = params as [string, string];
          const c = challenges.get(cId);
          if (c && c.owner_id === ownerId && c.purpose === "midnight_proof") {
            return { rows: [{ ...c }] };
          }
          return { rows: [] };
        }

        // 5. consumeMidnightChallenge
        if (sql.includes("UPDATE challenges SET used_at = $3")) {
          const [cId, ownerId, nowTime] = params as [string, string, Date];
          const c = challenges.get(cId);
          if (c && c.owner_id === ownerId && c.used_at === null && c.expires_at > nowTime) {
            c.used_at = nowTime;
            return { rows: [{ id: c.id }] };
          }
          return { rows: [] };
        }

        // 6. policy_events insert
        if (sql.includes("INSERT INTO policy_events")) {
          const [decision, reasonCode, , resource] = params as [string, string, string, string];
          policyEvents.push({ action: "SUPPLIER_VERIFY", decision, reason_code: reasonCode, resource });
          return { rows: [{ id: "event-1" }] };
        }

        return { rows: [] };
      },
    };

    return { db, challenges, policyEvents };
  }

  describe("Service: Mode 1 (Issue Challenge)", () => {
    it("issues a single-use random challenge bound to procurement and supplier", async () => {
      const { db, challenges } = createMockDb();

      const res = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });

      assert.equal(res.kind, "CHALLENGE_ISSUED");
      if (res.kind === "CHALLENGE_ISSUED") {
        assert.equal(res.data.mode, "challenge");
        assert.equal(res.data.supplier_id, SUPPLIER_A_ID);
        assert.equal(res.data.procurement_id, PROCUREMENT_ID);
        assert.ok(res.data.challenge_id);
        assert.equal(res.data.challenge_nonce.length, 64); // 32-byte hex

        const stored = challenges.get(res.data.challenge_id);
        assert.ok(stored);
        assert.equal(stored.nonce, res.data.challenge_nonce);
        assert.equal(stored.used_at, null);
      }
    });

    it("rejects challenge request when procurement does not belong to owner session", async () => {
      const { db } = createMockDb();

      const res = await issueChallenge(db, {
        ownerId: OTHER_OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });

      assert.equal(res.kind, "BAD_REQUEST");
      if (res.kind === "BAD_REQUEST") {
        assert.equal(res.status, 404);
        assert.ok(res.reason.includes("Procurement not found"));
      }
    });

    it("rejects challenge request for non-existent supplier", async () => {
      const { db } = createMockDb();

      const res = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: "50000000-0000-4000-8000-000000000999",
        now: NOW,
      });

      assert.equal(res.kind, "BAD_REQUEST");
      if (res.kind === "BAD_REQUEST") {
        assert.equal(res.status, 404);
        assert.ok(res.reason.includes("Supplier not found"));
      }
    });
  });

  describe("Service: Mode 2 (Verify Proof & Replay Protection)", () => {
    it("verifies a valid proof for Supplier A and records ALLOW policy event", async () => {
      const { db, challenges, policyEvents } = createMockDb();

      // Issue challenge
      const chalRes = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      assert.equal(chalRes.kind, "CHALLENGE_ISSUED");
      const { challenge_id, challenge_nonce } = (chalRes as { data: { challenge_id: string; challenge_nonce: string } }).data;

      // Verify proof
      const validProof = {
        subject_id: SUPPLIER_A_ID,
        issuer_ref: ALLOWLISTED_ISSUER_REF,
        expiry_date: "2026-12-31T23:59:59.000Z",
        challenge_nonce,
      };

      const verifyRes = await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_A_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: validProof,
        now: NOW,
      });

      assert.equal(verifyRes.kind, "VERIFIED");
      if (verifyRes.kind === "VERIFIED") {
        assert.equal(verifyRes.data.mode, "verify");
        assert.equal(verifyRes.data.valid, true);
        assert.equal(verifyRes.data.supplier_id, SUPPLIER_A_ID);
        assert.equal(verifyRes.data.issuer_ref, ALLOWLISTED_ISSUER_REF);
        assert.equal(verifyRes.data.fallback_label, MIDNIGHT_FALLBACK_LABEL);
      }

      // Check challenge consumed atomically
      const c = challenges.get(challenge_id);
      assert.notEqual(c?.used_at, null);

      // Check audit event
      assert.equal(policyEvents.length, 1);
      assert.equal(policyEvents[0]!.decision, "ALLOW");
      assert.equal(policyEvents[0]!.reason_code, "ALLOW");
    });

    it("prevents replay attacks: second verification with the same challenge is rejected", async () => {
      const { db } = createMockDb();

      const chalRes = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      const { challenge_id, challenge_nonce } = (chalRes as { data: { challenge_id: string; challenge_nonce: string } }).data;

      const validProof = {
        subject_id: SUPPLIER_A_ID,
        issuer_ref: ALLOWLISTED_ISSUER_REF,
        expiry_date: "2026-12-31T23:59:59.000Z",
        challenge_nonce,
      };

      // First run consumes challenge
      await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_A_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: validProof,
        now: NOW,
      });

      // Second run must be rejected as already used
      const replayRes = await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_A_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: validProof,
        now: NOW,
      });

      assert.equal(replayRes.kind, "BAD_REQUEST");
      if (replayRes.kind === "BAD_REQUEST") {
        assert.equal(replayRes.status, 400);
        assert.ok(replayRes.reason.includes("CHALLENGE_ALREADY_USED"));
      }
    });

    it("rejects expired challenge (exceeding 5-minute TTL)", async () => {
      const { db } = createMockDb();

      const chalRes = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      const { challenge_id, challenge_nonce } = (chalRes as { data: { challenge_id: string; challenge_nonce: string } }).data;

      const validProof = {
        subject_id: SUPPLIER_A_ID,
        issuer_ref: ALLOWLISTED_ISSUER_REF,
        expiry_date: "2026-12-31T23:59:59.000Z",
        challenge_nonce,
      };

      // 6 minutes later (expired)
      const futureNow = new Date(NOW.getTime() + 6 * 60 * 1000);

      const expiredRes = await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_A_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: validProof,
        now: futureNow,
      });

      assert.equal(expiredRes.kind, "BAD_REQUEST");
      if (expiredRes.kind === "BAD_REQUEST") {
        assert.equal(expiredRes.status, 400);
        assert.ok(expiredRes.reason.includes("CHALLENGE_EXPIRED"));
      }
    });

    it("in-circuit subject binding: marks valid=false when credential for Supplier A is evaluated for Supplier B", async () => {
      const { db, policyEvents } = createMockDb();

      const chalRes = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_B_ID, // Challenge issued for Supplier B
        now: NOW,
      });
      const { challenge_id, challenge_nonce } = (chalRes as { data: { challenge_id: string; challenge_nonce: string } }).data;

      // Proof carrying Supplier A's subject ID
      const mismatchedProof = {
        subject_id: SUPPLIER_A_ID,
        issuer_ref: ALLOWLISTED_ISSUER_REF,
        expiry_date: "2026-12-31T23:59:59.000Z",
        challenge_nonce,
      };

      const verifyRes = await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_B_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: mismatchedProof,
        now: NOW,
      });

      assert.equal(verifyRes.kind, "VERIFIED");
      if (verifyRes.kind === "VERIFIED") {
        assert.equal(verifyRes.data.valid, false);
        assert.ok(verifyRes.data.reason?.includes("Subject mismatch"));
      }

      // Check audit event DENY
      assert.equal(policyEvents[0]!.decision, "DENY");
      assert.equal(policyEvents[0]!.reason_code, "RESOURCE_OUT_OF_SCOPE");
    });

    it("marks valid=false when credential is expired as of verification date", async () => {
      const { db } = createMockDb();

      const chalRes = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      const { challenge_id, challenge_nonce } = (chalRes as { data: { challenge_id: string; challenge_nonce: string } }).data;

      const expiredProof = {
        subject_id: SUPPLIER_A_ID,
        issuer_ref: ALLOWLISTED_ISSUER_REF,
        expiry_date: "2025-01-01T00:00:00.000Z", // Expired
        challenge_nonce,
      };

      const verifyRes = await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_A_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: expiredProof,
        now: NOW,
      });

      assert.equal(verifyRes.kind, "VERIFIED");
      if (verifyRes.kind === "VERIFIED") {
        assert.equal(verifyRes.data.valid, false);
        assert.ok(verifyRes.data.reason?.includes("Credential expired"));
      }
    });

    it("marks valid=false when credential is from a non-allowlisted issuer", async () => {
      const { db } = createMockDb();

      const chalRes = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      const { challenge_id, challenge_nonce } = (chalRes as { data: { challenge_id: string; challenge_nonce: string } }).data;

      const badIssuerProof = {
        subject_id: SUPPLIER_A_ID,
        issuer_ref: "Untrusted Rogue Registry",
        expiry_date: "2026-12-31T23:59:59.000Z",
        challenge_nonce,
      };

      const verifyRes = await verifyProof(db, {
        ownerId: OWNER_ID,
        supplierId: SUPPLIER_A_ID,
        procurementId: PROCUREMENT_ID,
        challengeId: challenge_id,
        proof: badIssuerProof,
        now: NOW,
      });

      assert.equal(verifyRes.kind, "VERIFIED");
      if (verifyRes.kind === "VERIFIED") {
        assert.equal(verifyRes.data.valid, false);
        assert.ok(verifyRes.data.reason?.includes("Issuer mismatch"));
      }
    });
  });

  describe("HTTP Route: POST /api/suppliers/:id/verify", () => {
    it("returns 401 UNAUTHENTICATED when called without an owner session", async () => {
      const { db } = createMockDb();
      const app = buildApp({
        db,
        integrityKey: "test-grant-key",
        ownerLogin: { login: "owner", password: "pwd" },
      });

      const res = await app.inject({
        method: "POST",
        url: `/api/suppliers/${SUPPLIER_A_ID}/verify`,
        payload: { procurement_id: PROCUREMENT_ID },
      });

      assert.equal(res.statusCode, 401);
      assert.deepEqual(res.json(), { error: "UNAUTHENTICATED" });
      await app.close();
    });

    it("returns 400 INVALID_REQUEST when supplier id parameter is malformed", async () => {
      const { db } = createMockDb();
      const app = buildApp({
        db,
        integrityKey: "test-grant-key",
        ownerLogin: { login: "owner", password: "pwd" },
      });

      // Login to get cookie
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { login: "owner", password: "pwd" },
      });
      const cookie = (loginRes.headers["set-cookie"] as string).split(";")[0];

      const res = await app.inject({
        method: "POST",
        url: "/api/suppliers/not-a-uuid/verify",
        headers: { cookie },
        payload: { procurement_id: PROCUREMENT_ID },
      });

      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.json(), { error: "INVALID_REQUEST" });
      await app.close();
    });

    it("executes Mode 1 (challenge) and Mode 2 (verify) end-to-end through Fastify route", async () => {
      const { db } = createMockDb();
      const app = buildApp({
        db,
        integrityKey: "test-grant-key",
        ownerLogin: { login: "owner", password: "pwd" },
      });

      // Login to get cookie
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { login: "owner", password: "pwd" },
      });
      const cookie = (loginRes.headers["set-cookie"] as string).split(";")[0];

      // Mode 1: Request challenge
      const chalRes = await app.inject({
        method: "POST",
        url: `/api/suppliers/${SUPPLIER_A_ID}/verify`,
        headers: { cookie },
        payload: { procurement_id: PROCUREMENT_ID },
      });

      assert.equal(chalRes.statusCode, 200);
      const chalBody = chalRes.json() as {
        mode: string;
        challenge_id: string;
        challenge_nonce: string;
      };
      assert.equal(chalBody.mode, "challenge");
      assert.ok(chalBody.challenge_id);
      assert.ok(chalBody.challenge_nonce);

      // Mode 2: Verify valid proof
      const verifyRes = await app.inject({
        method: "POST",
        url: `/api/suppliers/${SUPPLIER_A_ID}/verify`,
        headers: { cookie },
        payload: {
          procurement_id: PROCUREMENT_ID,
          challenge_id: chalBody.challenge_id,
          proof: {
            subject_id: SUPPLIER_A_ID,
            issuer_ref: ALLOWLISTED_ISSUER_REF,
            expiry_date: "2026-12-31T23:59:59.000Z",
            challenge_nonce: chalBody.challenge_nonce,
          },
        },
      });

      assert.equal(verifyRes.statusCode, 200);
      const verifyBody = verifyRes.json() as {
        mode: string;
        valid: boolean;
        supplier_id: string;
        fallback_label: string;
      };
      assert.equal(verifyBody.mode, "verify");
      assert.equal(verifyBody.valid, true);
      assert.equal(verifyBody.supplier_id, SUPPLIER_A_ID);
      assert.equal(verifyBody.fallback_label, MIDNIGHT_FALLBACK_LABEL);

      await app.close();
    });

    it("enforces honest Level 2 label when unconfigured, fails closed on missing nonce/expiry, and upgrades to Level 1 only with a verified Midnight Preview indexer tx", async () => {
      assert.equal(MIDNIGHT_FALLBACK_LABEL, MIDNIGHT_LEVEL_2_LABEL);

      // 1. Missing challenge_nonce fails closed in fallback mode
      const { db: dbMissing } = createMockDb();
      const ch1 = await issueChallenge(dbMissing, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      assert.equal(ch1.kind, "CHALLENGE_ISSUED");
      const missingNonceRes = await verifyProof(dbMissing, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        challengeId: ch1.data.challenge_id,
        proof: {
          subject_id: SUPPLIER_A_ID,
          issuer_ref: ALLOWLISTED_ISSUER_REF,
          expiry_date: "2026-12-31T23:59:59.000Z",
        },
        now: NOW,
      });
      assert.equal(missingNonceRes.kind, "VERIFIED");
      assert.equal(missingNonceRes.data.valid, false);
      assert.equal(missingNonceRes.data.verification_mode, "simulated_fallback");
      assert.equal(missingNonceRes.data.fallback_label, MIDNIGHT_LEVEL_2_LABEL);

      // 2. Real Midnight Preview verifier upgrades to Level 1 when indexer confirms contract + supplier + nonce
      const { db: dbLive } = createMockDb();
      const ch2 = await issueChallenge(dbLive, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      assert.equal(ch2.kind, "CHALLENGE_ISSUED");
      const contractAddr = "0200" + "aa".repeat(32);
      const txHash = "bb".repeat(32);
      const previewVerifier = createMidnightPreviewVerifier({
        indexerUrl: "https://indexer.preview.midnight.network/api/v1/graphql",
        contractAddress: contractAddr,
        fetch: async () =>
          new Response(
            JSON.stringify({
              data: {
                transactions: [
                  {
                    hash: txHash,
                    contractActions: [
                      {
                        address: contractAddr,
                        state: {
                          last_verified_supplier: SUPPLIER_A_ID,
                          last_challenge_nonce: ch2.data.challenge_nonce,
                        },
                      },
                    ],
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      });

      const level1Res = await verifyProof(dbLive, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        challengeId: ch2.data.challenge_id,
        proof: { tx_hash: txHash },
        now: NOW,
        midnightVerifier: previewVerifier,
      });
      assert.equal(level1Res.kind, "VERIFIED");
      assert.equal(level1Res.data.valid, true);
      assert.equal(level1Res.data.verification_mode, "midnight_preview_zk");
      assert.equal(level1Res.data.fallback_label, MIDNIGHT_LEVEL_1_LABEL);
      assert.equal(level1Res.data.midnight_tx_hash, txHash);

      // 3. Unreachable Midnight Preview indexer fails closed (valid: false)
      const { db: dbDown } = createMockDb();
      const ch3 = await issueChallenge(dbDown, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      assert.equal(ch3.kind, "CHALLENGE_ISSUED");
      const downVerifier = createMidnightPreviewVerifier({
        indexerUrl: "https://indexer.preview.midnight.network/api/v1/graphql",
        contractAddress: contractAddr,
        fetch: async () => {
          throw new Error("ECONNREFUSED");
        },
      });
      const downRes = await verifyProof(dbDown, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        challengeId: ch3.data.challenge_id,
        proof: { tx_hash: txHash },
        now: NOW,
        midnightVerifier: downVerifier,
      });
      assert.equal(downRes.kind, "VERIFIED");
      assert.equal(downRes.data.valid, false);
      assert.match(downRes.data.reason ?? "", /unreachable/i);
    });

    it("matches real Midnight Preview Ledger 9 serialized state encoding UUID as 16-byte hex inside Bytes<32>", async () => {
      const { db } = createMockDb();
      const ch = await issueChallenge(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        now: NOW,
      });
      assert.equal(ch.kind, "CHALLENGE_ISSUED");

      const contractAddr = "0845581b9ea04ebc86594245ce5e4003c87527bda9cb169ecd62ce8a98ea3317";
      const txHash = "905dd95eb8e401210d31133f2272cefea584843e64b4e031b2aa62180fb58607";
      const supplierUuidHex = SUPPLIER_A_ID.replace(/-/g, "").toLowerCase();
      const serializedStateHex = `6d69646e696768743a636f6e74726163742d73746174655b76385d3a${supplierUuidHex}0000${ch.data.challenge_nonce}`;

      const verifier = createMidnightPreviewVerifier({
        indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql",
        contractAddress: contractAddr,
        allowLegacyOpaqueSubstringScan: true, // explicit degraded opt-in: opaque state, no compiled-contract decoder
        fetch: async () =>
          new Response(
            JSON.stringify({
              data: {
                transactions: [
                  {
                    hash: txHash,
                    contractActions: [{ address: contractAddr, state: serializedStateHex }],
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      });

      const res = await verifyProof(db, {
        ownerId: OWNER_ID,
        procurementId: PROCUREMENT_ID,
        supplierId: SUPPLIER_A_ID,
        challengeId: ch.data.challenge_id,
        proof: { tx_hash: txHash },
        now: NOW,
        midnightVerifier: verifier,
      });
      assert.equal(res.kind, "VERIFIED");
      assert.equal(res.data.valid, true);
      // Changed from `verification_level === 1` and `midnight_tx_hash === txHash`: a legacy substring match over
      // opaque state is degraded and must not earn the Level 1 label or an evidence hash (review of PR #285).
      assert.equal(res.data.verification_level, 2);
      assert.notEqual(res.data.midnight_tx_hash, txHash);
    });
  });
});
