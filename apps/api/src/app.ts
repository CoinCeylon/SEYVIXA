// T1.1b, T2.1 and T1.2a, Blueprint 6.1, 6.2 and 7: the API app, owner login, POST /api/agents/:id/grants and
// POST /api/actions/evaluate. More routes arrive with their own cards. The owner comes only from the server-side session (getSessionOwnerId).
// Nothing in the request can name the owner, and an agent credential is never accepted here.
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z } from "zod";
import type { LlmProvider } from "@seyvixa/agents/llm-provider";
import {
  type BudgetSummary,
  actionTwinSimulateRequestSchema,
  actionTwinSimulationResultSchema,
  createProcurementRequestSchema,
  createQuoteRequestSchema,
  gatewayRequestSchema,
  gatewayResponseSchema,
  idSchema,
  procurementDetailResponseSchema,
  positiveLkrAmountSchema,
  timestampSchema,
  workflowControlRequestSchema,
  type ReasonCode,
  sourceXDiscoverRequestSchema,
  type WorkflowStep,
} from "@seyvixa/shared";
import {
  InvalidActionRequest,
  createsActionRecord,
  insertActionWithEvent,
  prepareAction,
  type EscrowConfig,
  type PreparedAction,
} from "./actions.ts";
import { BudgetGuardError, createGetBudget, type BudgetGuard } from "@seyvixa/budget";
import { authenticateAgent, type Queryable } from "./agent-auth.ts";
import {
  getOwnedProcurement,
  insertProcurement,
  insertQuote,
  listDecisionLog,
  listPermissions,
  listQuotes,
  settlementSummary,
  supplierExists,
} from "./owner-scope.ts";
import { approveAction, type ApprovalFailure } from "./approvals.ts";
import { listProcurementQuoteAuthenticity, storeQuoteRevision } from "./quote-shield.ts";
import { createChainExecutors, type ChainPort, type SettlementSucceededHook } from "./chain-actions.ts";
import type { ConnectorClient } from "./connector-client.ts";
import { createReadExecutors } from "./read-actions.ts";
import {
  prepareEscrowLock,
  prepareEscrowRefund,
  prepareEscrowRelease,
  type EscrowPrepareDeps,
} from "./escrow-prepare.ts";
import {
  verifyStoredReceipt,
  type ReceiptVerifyRouteDeps,
} from "./receipts.ts";
import { registerObservabilityRoutes } from "./observability.ts";
import {
  issueChallenge,
  issueChallengeRequestSchema,
  listMidnightVerifications,
  verifyProof,
  verifyProofRequestSchema,
  type MidnightProofVerifier,
} from "./supplier-verify.ts";
import { DEFAULT_EXECUTORS, executeAction, type ExecuteTransaction, type Executors } from "./execute.ts";
import { createTicket } from "./tickets.ts";
import { API_GRANT_ISSUER, checkScopesForNewGrant, createGrant, loadValidGrant } from "./grants.ts";
import {
  BUDGET_RESERVE_TOOL,
  DENY_MESSAGES,
  POLICY_VERSION,
  checkPolicy,
  isEscrowAction,
  procurementForEvent,
  recordPolicyEvent,
  type PolicyResult,
} from "./policy.ts";
import {
  createFirebaseTokenVerifier,
  FirebaseAuthError,
  type VerifiedFirebaseUser,
} from "./firebase-auth.ts";
import {
  DEMO_OWNER_ID,
  LoginLimiter,
  SESSION_TTL_MS,
  SIMULATE_MAX_PER_WINDOW,
  SIMULATE_WINDOW_MS,
  SessionStore,
  SlidingWindowRateLimiter,
  loginMatches,
  readSessionCookie,
  sessionCookieHeader,
  clearSessionCookieHeader,
  type OwnerLogin,
} from "./session.ts";
import { simulateAction, type ActionTwinExplanationEnhancer } from "./action-twin.ts";
import { executeWorkflowControl, getOwnedProcurementWorkflow } from "./workflow.ts";
import {
  listSourceXSearchRuns,
  runOwnerSourceXDiscovery,
  type SourceXLlmExtractor,
} from "./sourcex-live.ts";
import { getEscrowLifecycle, reconcileProcurementEscrow } from "./escrow-lifecycle.ts";
import {
  AGENT_PROVIDERS,
  AGENT_TYPES,
  getOwnerAgent,
  getOwnerAgentPermissions,
  listOwnerAgents,
  recordAgentRegistryAudit,
  registerAgent,
  setOwnerAgentPermissions,
  transitionOwnerAgentStatus,
  updateOwnerAgent,
} from "./agent-registry.ts";

// Returns the session's owner id, or null when there is no valid session (T2.1, decisions D19 and D35).
export type GetSessionOwnerId = (request: FastifyRequest) => Promise<string | null>;

// Decision D33: never log the authorization or cookie headers.
export const LOG_REDACT_PATHS = ["req.headers.authorization", "req.headers.cookie"];

// Strict: owner_id, agent_id, issuer, integrity_tag or any other key in the body is rejected.
const createGrantBody = z.strictObject({
  scopes: z.array(z.string()),
  spend_limit: positiveLkrAmountSchema,
  expires_at: timestampSchema,
});
const paramsSchema = z.strictObject({ id: idSchema });
const emptyQuerySchema = z.strictObject({});
// T2.3: the approval body. Strict, so no owner, hash, nonce or expiry can ride along. The message the wallet signed is
// rebuilt by the server from the stored action.
// T1.3a: the execute body. The caller sends only the action id, the ticket and, for owner-signed escrow actions
// (T1.3b), the signed transaction. Never a payload, hash, owner or agent.
const executeRequestSchema = z.strictObject({ action_id: idSchema, ticket: z.string().min(1).optional(), signed_tx: z.string().min(1).optional() });
const approvalRequestSchema = z.strictObject({ action_id: idSchema, signature: z.string().min(1), key: z.string().min(1) });
// T7.6: escrow prepare body. Strict — carries only action_id; no amount, address, deadline or owner can ride along.
const escrowPrepareBodySchema = z.strictObject({ action_id: idSchema });
const APPROVAL_STATUS: Record<ApprovalFailure, number> = {
  NOT_FOUND: 404,
  WRONG_ACTION_TYPE: 409,
  NOT_PENDING_APPROVAL: 409,
  APPROVAL_EXPIRED: 409,
  WALLET_NOT_REGISTERED: 409,
  INVALID_SIGNATURE: 400,
  NONCE_REUSED: 409,
};
// POST /api/budget/reservations (D2, T4.1b). The agent comes from the credential, never from the body.
const reserveBody = z.strictObject({
  procurement_id: idSchema,
  amount_lkr: positiveLkrAmountSchema,
  idempotency_key: z.string().min(1).max(128),
});
// Login body: strict, so no owner_id (or anything else) can ride along.
const loginBody = z.strictObject({ login: z.string().min(1).max(256), password: z.string().min(1).max(256) });

// PR #214: AI Agent Registry & Centralized Permission Management request schemas.
// Strict objects ensure owner_id, status, provider_verified, or credential_hash can never be supplied by callers.
const registerAgentBody = z.strictObject({
  name: z.string().min(2).max(100),
  provider: z.enum(AGENT_PROVIDERS).optional(),
  agent_type: z.enum(AGENT_TYPES).optional(),
  description: z.string().max(500).nullable().optional(),
});
const updateAgentBody = z.strictObject({
  name: z.string().min(2).max(100).optional(),
  provider: z.enum(AGENT_PROVIDERS).optional(),
  agent_type: z.enum(AGENT_TYPES).optional(),
  description: z.string().max(500).nullable().optional(),
});
const agentLifecycleReasonBody = z.strictObject({
  reason: z.string().max(300).optional(),
});
const setAgentPermissionsBody = z.strictObject({
  scopes: z.array(z.string()).optional(),
  spend_limit: positiveLkrAmountSchema.optional(),
  expires_at: timestampSchema.optional(),
  revoke_all: z.boolean().optional(),
});

export type AppOptions = {
  db: Queryable;
  // The seeded demo owner login (ownerLoginFromEnv). A login with these values maps to ownerId.
  ownerLogin: OwnerLogin;
  // The seeded owner's user id. Defaults to DEMO_OWNER_ID.
  ownerId?: string;
  // Set the Secure flag on the session cookie. Defaults to true when NODE_ENV is "production".
  secureCookie?: boolean;
  integrityKey: string;
  // Fixed demo escrow values (T1.2b). Without them, evaluate cannot build an escrow or purchase action and answers 500.
  escrow?: EscrowConfig;
  // T7.6: unsigned escrow transaction builder wiring for POST /api/escrows, /:id/release, /:id/refund.
  escrowPrepare?: EscrowPrepareDeps;
  // T8.6: receipt verification configuration for GET /api/receipts/:id/verify (configured trusted fingerprint + chainReader).
  receiptVerify?: ReceiptVerifyRouteDeps;
  // T5.5 / T5.4-R: optional live Midnight Preview ZK proof verifier. When omitted, POST /api/suppliers/:id/verify stays honestly at Level 2.
  midnightVerifier?: MidnightProofVerifier;
  // DP04: when true, refuse simulated fallback if midnightVerifier is not configured.
  midnightRequireLivePreview?: boolean;
  // The budget guard (T4.1a) for POST /api/budget/reservations. Without it that route answers 500.
  budget?: BudgetGuard;
  // Optional bounded LLM extractor for SourceX AI live supplier discovery (DP02).
  sourcexLlmExtractor?: SourceXLlmExtractor;
  // T1.3a: runs one database transaction for POST /api/actions/execute (a pooled BEGIN/COMMIT in production, a
  // savepoint in tests). Without it that route answers 500. executors add or replace the external call per action type.
  transaction?: ExecuteTransaction;
  executors?: Executors;
  // T1.3b, T1.3c: the chain. With it, escrow actions get real executors and retries reconcile. Without it they are
  // not executable (ACTION_NOT_EXECUTABLE). Built in main.ts from the chain config (BB).
  chain?: ChainPort;
  // Optional idempotent hook run after ESCROW_RELEASE / ESCROW_REFUND reconciles to SUCCEEDED (e.g., auto-generating signed receipts).
  onSettlementSucceeded?: SettlementSucceededHook;
  // BC: the connector client. With it, read actions (search, quote read, file read) get executors. Without it they are
  // not executable (ACTION_NOT_EXECUTABLE). Only the gateway holds the connector credential (Blueprint 6.2).
  connectors?: ConnectorClient;
  // Read-only budget summary for GET /api/procurements/:id (guide 4.3 getBudget, Prabhath's T4.3). Until it is
  // connected the route returns a clearly marked stub, never made-up numbers.
  getBudget?: (procurementId: string) => Promise<BudgetSummary>;
  // ActionTwin AI (AQT2, AQT3): optional Gemini explainer & simulate rate limit override for tests.
  actionTwinExplainer?: ActionTwinExplanationEnhancer;
  // D80: optional LLM provider for the advisory TRUST_RAG ranking. Null/absent = deterministic fallback.
  trustRagLlmProvider?: LlmProvider | null;
  simulateRateLimitMax?: number;
  // Connected owner-controlled workflow test hooks.
  workflowStepTimeoutMs?: number;
  workflowBeforeStep?: (step: WorkflowStep) => Promise<void>;
  workflowSkipImmediateOutboxDrain?: boolean;
  logger?: false | { stream?: NodeJS.WritableStream; level?: string };
  now?: () => Date;
  // Optional Firebase Authentication project ID (e.g., "seyvixa") and custom verifier override for tests.
  firebaseProjectId?: string;
  verifyFirebaseToken?: (idToken: string) => Promise<VerifiedFirebaseUser>;
};

export function buildApp(options: AppOptions): FastifyInstance {
  const { db, integrityKey, ownerLogin } = options;
  const demoOwnerId = options.ownerId ?? DEMO_OWNER_ID;
  const secureCookie = options.secureCookie ?? process.env.NODE_ENV === "production";
  const now = options.now ?? (() => new Date());
  const sessions = new SessionStore(now);
  const limiter = new LoginLimiter(now);
  const simulateLimiter = new SlidingWindowRateLimiter(
    now,
    options.simulateRateLimitMax ?? SIMULATE_MAX_PER_WINDOW,
    SIMULATE_WINDOW_MS,
  );

  // The one source of owner identity. Reads only the session cookie and fails closed.
  const getSessionOwnerId: GetSessionOwnerId = async (request) => {
    try {
      return sessions.ownerFor(readSessionCookie(request.headers));
    } catch {
      return null;
    }
  };
  const logger =
    options.logger === false
      ? false
      : { level: "info", ...options.logger, redact: { paths: LOG_REDACT_PATHS, censor: "[Redacted]" } };
  // Fastify's default request log has no headers. Add them, so the redact paths above are doing real work
  // (and a test can fail if they are removed). authorization and cookie are replaced by "[Redacted]".
  const app = Fastify({
    logger:
      logger === false
        ? false
        : {
            ...logger,
            serializers: {
              req: (request: FastifyRequest) => ({
                method: request.method,
                url: request.url,
                headers: request.headers,
              }),
            },
          },
  });

  // Generic errors only: no stack, no database text, nothing from the request.
  registerObservabilityRoutes(app, db);
  app.setErrorHandler((error, request, reply) => {
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      return reply.code(status).send({ error: "BAD_REQUEST" });
    }
    request.log.error({ err: { type: (error as Error).name } }, "request failed");
    return reply.code(500).send({ error: "INTERNAL_ERROR" });
  });

  // Owner login (T2.1). Not a product endpoint (Blueprint 7: login is not counted as a product API).
  // One generic 401 for every failure. Nothing from the request is logged.
  app.post("/api/auth/login", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const retryAfter = limiter.retryAfterSeconds();
    if (retryAfter > 0) {
      reply.header("Retry-After", String(retryAfter));
      return reply.code(429).send({ error: "TOO_MANY_ATTEMPTS" });
    }
    const body = loginBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    // Count the attempt as a failure now, before any await, so parallel requests cannot all pass the lock
    // check above before one failure is counted. A success clears the count below.
    limiter.recordFailure();
    const owner = await db.query("SELECT id FROM users WHERE id = $1", [demoOwnerId]);
    const ownerExists = owner.rows.length === 1;
    if (!loginMatches(ownerLogin, body.data) || !ownerExists) {
      request.log.warn({ event: "owner_login_failed" }, "owner login failed");
      return reply.code(401).send({ error: "UNAUTHENTICATED" });
    }
    limiter.recordSuccess();
    const sessionId = sessions.create(demoOwnerId, {
      displayName: body.data.login,
      email: null,
      provider: "owner",
    });
    reply.header(
      "Set-Cookie",
      sessionCookieHeader(sessionId, { secure: secureCookie, maxAgeSeconds: SESSION_TTL_MS / 1000 }),
    );
    request.log.info({ event: "owner_login", owner_id: demoOwnerId }, "owner logged in");
    return reply.code(200).send({ authenticated: true });
  });

  // Firebase Authentication exchange (Google, GitHub, Email & Password).
  // Verifies the RS256 Firebase ID token against Google's official X.509 certs and issues the standard HttpOnly session cookie.
  const firebaseLoginBody = z.strictObject({ idToken: z.string().min(20).max(16384) });
  const firebaseProjectId = options.firebaseProjectId ?? process.env.FIREBASE_PROJECT_ID?.trim() ?? "";
  const verifyFirebaseToken =
    options.verifyFirebaseToken ??
    (firebaseProjectId
      ? createFirebaseTokenVerifier({ projectId: firebaseProjectId, now })
      : null);

  app.post("/api/auth/firebase", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (!verifyFirebaseToken) {
      return reply.code(503).send({ error: "FIREBASE_AUTH_NOT_CONFIGURED" });
    }
    const retryAfter = limiter.retryAfterSeconds();
    if (retryAfter > 0) {
      reply.header("Retry-After", String(retryAfter));
      return reply.code(429).send({ error: "TOO_MANY_ATTEMPTS" });
    }
    const body = firebaseLoginBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    limiter.recordFailure();
    let firebaseUser: VerifiedFirebaseUser;
    try {
      firebaseUser = await verifyFirebaseToken(body.data.idToken);
    } catch (err) {
      const code = err instanceof FirebaseAuthError ? err.code : "INVALID_TOKEN";
      request.log.warn({ event: "firebase_login_failed", code }, "firebase login failed");
      if (code === "CERTS_UNAVAILABLE") {
        return reply.code(503).send({ error: "FIREBASE_VERIFICATION_UNAVAILABLE" });
      }
      return reply.code(401).send({ error: "UNAUTHENTICATED" });
    }
    const owner = await db.query("SELECT id FROM users WHERE id = $1", [demoOwnerId]);
    if (owner.rows.length !== 1) {
      return reply.code(401).send({ error: "UNAUTHENTICATED" });
    }
    limiter.recordSuccess();
    const displayName =
      firebaseUser.name?.trim() ||
      (firebaseUser.email ? firebaseUser.email.split("@")[0] : "") ||
      "Owner";
    const sessionId = sessions.create(demoOwnerId, {
      displayName,
      email: firebaseUser.email,
      provider: firebaseUser.provider,
    });
    reply.header(
      "Set-Cookie",
      sessionCookieHeader(sessionId, { secure: secureCookie, maxAgeSeconds: SESSION_TTL_MS / 1000 }),
    );
    request.log.info(
      { event: "owner_firebase_login", owner_id: demoOwnerId, provider: firebaseUser.provider },
      "owner logged in via firebase",
    );
    return reply.code(200).send({
      authenticated: true,
      user: {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        name: displayName,
        provider: firebaseUser.provider,
      },
    });
  });

  // Returns the current authenticated user's display profile for the console sidebar.
  app.get("/api/auth/me", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const sessionId = readSessionCookie(request.headers);
    const ownerId = sessions.ownerFor(sessionId);
    if (!ownerId) return reply.code(401).send({ authenticated: false });
    const profile = sessions.profileFor(sessionId);
    return reply.code(200).send({
      authenticated: true,
      role: "owner",
      name: profile?.displayName ?? "Owner",
      email: profile?.email ?? null,
      provider: profile?.provider ?? "owner",
    });
  });

  // Explicit logout: revokes the server-side session and clears the HttpOnly cookie.
  app.post("/api/auth/logout", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const sessionId = readSessionCookie(request.headers);
    sessions.revoke(sessionId);
    reply.header("Set-Cookie", clearSessionCookieHeader(secureCookie));
    request.log.info({ event: "owner_logout" }, "owner logged out");
    return reply.code(200).send({ authenticated: false });
  });

  // Evaluate (T1.2a, Blueprint 6.2, decisions D17 and D36). The caller comes from the credential or the session,
  // never from the body. An Authorization header means an agent; without one the owner session is used, and
  // the owner may only ask for escrow actions. Every decision writes a policy_events row before the response.
  // A decision is data, not an HTTP status: DENY and the others answer 200, and a client must treat anything
  // but ALLOW as "not allowed". An ALLOW stores the action record and returns the ticket (T1.2b, T1.2c; read tools
  // since BC). Nothing from the request body is logged.
  app.post("/api/actions/evaluate", async (request, reply) => {
    let caller: { kind: "agent"; agentId: string } | { kind: "owner"; ownerId: string };
    let inactiveAgentId: string | null = null;
    if (request.headers.authorization !== undefined) {
      const auth = await authenticateAgent(request, db);
      if (auth.ok) {
        caller = { kind: "agent", agentId: auth.agentId };
        await db.query("UPDATE agents SET last_activity_at = $2 WHERE id = $1", [auth.agentId, now()]).catch(() => undefined);
      } else if (auth.kind === "AGENT_INACTIVE") {
        caller = { kind: "agent", agentId: auth.agentId };
        inactiveAgentId = auth.agentId;
      } else return reply.code(401).send({ error: "UNAUTHENTICATED" });
    } else {
      let ownerId: string | null;
      try {
        ownerId = await getSessionOwnerId(request);
      } catch {
        ownerId = null;
      }
      if (typeof ownerId !== "string" || ownerId === "") return reply.code(401).send({ error: "UNAUTHENTICATED" });
      const owner = await db.query("SELECT id FROM users WHERE id = $1", [ownerId]);
      if (owner.rows.length !== 1) return reply.code(401).send({ error: "UNAUTHENTICATED" });
      caller = { kind: "owner", ownerId };
    }

    const body = gatewayRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const { tool, resource, parameters } = body.data;
    // The owner session is for escrow actions only. An agent's PROPOSE_PURCHASE must carry its total.
    if (caller.kind === "owner" && !isEscrowAction(tool)) return reply.code(400).send({ error: "INVALID_REQUEST" });
    if (tool === "PROPOSE_PURCHASE" && !positiveLkrAmountSchema.safeParse(parameters.total_lkr).success) {
      return reply.code(400).send({ error: "INVALID_REQUEST" });
    }

    const result: PolicyResult =
      inactiveAgentId !== null
        ? { decision: "DENY", reasonCode: "AGENT_INACTIVE" }
        : await checkPolicy(db, { caller, tool, resource, parameters }, integrityKey, now());
    // An owner caller only ever gets APPROVAL_REQUIRED or a 400 above, so a DENY always has an agent.
    const agentId = caller.kind === "agent" ? caller.agentId : null;
    const logDecision = () =>
      request.log.info(
        {
          event: "policy_decision",
          decision: result.decision,
          reason_code: result.decision === "DENY" ? result.reasonCode : undefined,
          agent_id: agentId,
          tool,
        },
        "policy decision",
      );

    if (result.decision === "DENY") {
      const procurementId = agentId === null ? null : await procurementForEvent(db, agentId, parameters, integrityKey, now());
      await recordPolicyEvent(db, { agentId, tool, resource, result, procurementId });
      logDecision();
      const response = gatewayResponseSchema.parse({
        decision: "DENY",
        reason_code: result.reasonCode,
        agent_id: agentId ?? "",
        requested_resource: resource,
        message: DENY_MESSAGES[result.reasonCode],
      });
      return reply.code(200).send(response);
    }
    // Every action type in the enum creates a record now (BC); this guard only keeps an unknown future type at 501.
    if (!createsActionRecord(tool)) {
      await recordPolicyEvent(db, { agentId, tool, resource, result });
      logDecision();
      return reply.code(501).send({ error: "NOT_IMPLEMENTED" });
    }

    // T1.2b: build and store the immutable action record (Blueprint 6.5). A request that cannot build a valid
    // action is a 400 and writes no event and no action, like the other 400s; it never says why.
    let prepared: PreparedAction;
    try {
      prepared = await prepareAction(db, { caller, tool, resource, integrityKey, decision: result.decision, parameters }, options.escrow, now());
    } catch (error) {
      if (error instanceof InvalidActionRequest) return reply.code(400).send({ error: "INVALID_REQUEST" });
      request.log.error({ event: "action_prepare_failed" }, "could not prepare the action");
      return reply.code(500).send({ error: "INTERNAL_ERROR" });
    }
    // T1.2c: an ALLOW gets a short-lived, single-use ticket bound to the action hash, the caller and the policy
    // version. Only its binding tag is stored; the ticket itself is returned once and never logged. Escrow
    // actions get theirs when the owner approves (T2.3).
    const ticket =
      result.decision === "ALLOW"
        ? createTicket({ actionHash: prepared.actionHash, caller, policyVersion: POLICY_VERSION }, now())
        : undefined;
    const actionId = await insertActionWithEvent(db, prepared, { agentId, tool, resource, decision: result.decision }, now(), ticket);
    logDecision();
    if (result.decision === "APPROVAL_REQUIRED") {
      let approvalNonce: string | undefined;
      let approvalExpiresAt: string | undefined;
      try {
        const parsedPayload = JSON.parse(prepared.canonicalPayload) as { nonce?: unknown; expiry?: unknown };
        if (typeof parsedPayload.nonce === "string") approvalNonce = parsedPayload.nonce;
        if (typeof parsedPayload.expiry === "string") approvalExpiresAt = parsedPayload.expiry;
      } catch {
        // Leave optional fields undefined if payload has no approval challenge fields.
      }
      const response = gatewayResponseSchema.parse({
        decision: "APPROVAL_REQUIRED",
        action_id: actionId,
        action_hash: prepared.actionHash,
        message: "Owner approval is required for this exact action.",
        ...(approvalNonce !== undefined ? { approval_nonce: approvalNonce } : {}),
        ...(approvalExpiresAt !== undefined ? { approval_expires_at: approvalExpiresAt } : {}),
      });
      return reply.code(200).send(response);
    }
    const allowed = gatewayResponseSchema.parse({
      decision: "ALLOW",
      action_id: actionId,
      action_hash: prepared.actionHash,
      ticket: ticket!.ticket,
      ticket_expires_at: ticket!.expiresAt.toISOString(),
    });
    return reply.code(200).send(allowed);
  });


  // Budget reservation (T4.1b, Blueprint 6.1, 6.4, 7; decisions D2, D2b, D4). Database only: no evaluate or execute and
  // no ticket. It authenticates the agent credential (no owner session), runs the same checkPolicy as evaluate
  // for the tool BUDGET_RESERVE (agent active, grant valid, scope budget:reserve, resource budget/<procurement id>,
  // spend limit against the amount), writes a policy_events row before the response, then asks the BudgetGuard
  // to reserve. A decision is data: every refusal answers 200 with the Blueprint 6.2 DENY body. The stored
  // idempotency key is "<agent id>:<client key>", so one agent can never collide with or read another agent's
  // key. A request that cannot be served (another owner's procurement, a key reused for a different request)
  // is a 400 that never says why. Nothing from the body is logged.
  app.post("/api/budget/reservations", async (request, reply) => {
    if (request.headers.authorization === undefined) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const auth = await authenticateAgent(request, db);
    let agentId: string;
    let inactive = false;
    if (auth.ok) agentId = auth.agentId;
    else if (auth.kind === "AGENT_INACTIVE") {
      agentId = auth.agentId;
      inactive = true;
    } else return reply.code(401).send({ error: "UNAUTHENTICATED" });

    const body = reserveBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const procurementId = body.data.procurement_id.toLowerCase();
    const amount = body.data.amount_lkr;
    const resource = `budget/${procurementId}`;
    const procurement = await db.query("SELECT owner_id FROM procurements WHERE id = $1", [procurementId]);
    const procurementOwner = procurement.rows[0]?.owner_id as string | undefined;
    // The event row may only point at a procurement that exists.
    const eventProcurementId = procurementOwner === undefined ? null : procurementId;

    const result: PolicyResult = inactive
      ? { decision: "DENY", reasonCode: "AGENT_INACTIVE" }
      : await checkPolicy(
          db,
          { caller: { kind: "agent", agentId }, tool: BUDGET_RESERVE_TOOL, resource, parameters: { procurement_id: procurementId, amount_lkr: amount } },
          integrityKey,
          now(),
        );
    const deny = (reasonCode: ReasonCode, limit?: { source: "OWNER_CONFIGURED"; kind: "MONTHLY" | "PER_TRANSACTION" }) =>
      reply.code(200).send(
        gatewayResponseSchema.parse({
          decision: "DENY",
          reason_code: reasonCode,
          agent_id: agentId,
          requested_resource: resource,
          message: limit === undefined ? DENY_MESSAGES[reasonCode] : `The action exceeds the owner-configured ${limit.kind === "MONTHLY" ? "monthly" : "per-transaction"} budget limit.`,
          ...(limit === undefined ? {} : { limit_source: limit.source, limit_kind: limit.kind }),
        }),
      );
    const logDecision = (decision: string, reasonCode?: string) =>
      request.log.info({ event: "policy_decision", decision, reason_code: reasonCode, agent_id: agentId, tool: BUDGET_RESERVE_TOOL }, "policy decision");

    if (result.decision !== "ALLOW") {
      // checkPolicy only returns ALLOW or DENY for an agent caller.
      const reasonCode: ReasonCode = result.decision === "DENY" ? result.reasonCode : "INTERNAL_ERROR";
      await recordPolicyEvent(db, {
        agentId,
        tool: BUDGET_RESERVE_TOOL,
        resource,
        result: { decision: "DENY", reasonCode },
        procurementId: eventProcurementId,
      });
      logDecision("DENY", reasonCode);
      return deny(reasonCode);
    }

    // Allowed by policy: now the request itself must be servable. The procurement must exist and belong to the
    // owner who granted this agent. Anything else is a plain 400 and writes nothing.
    if (options.budget === undefined) {
      request.log.error({ event: "budget_not_configured" }, "budget reservation needs a budget guard");
      return reply.code(503).send({ error: "BUDGET_UNAVAILABLE", message: "Budget reservation is not configured on this server." });
    }
    if (procurementOwner === undefined) return reply.code(400).send({ error: "INVALID_REQUEST" });
    // The grant that the policy check enforced (the live one with the latest expiry) must be this owner's. A revoked
    // or expired grant of the owner next to a live grant of someone else is not a grant from this owner.
    const grant = await loadValidGrant(db, agentId, integrityKey, now());
    if (!grant.ok || grant.grant.owner_id !== procurementOwner) return reply.code(400).send({ error: "INVALID_REQUEST" });

    // Audit first (the policy decision), then the state change. If the budget then refuses, a second row says so.
    await recordPolicyEvent(db, { agentId, tool: BUDGET_RESERVE_TOOL, resource, result, procurementId: procurementId });
    logDecision("ALLOW");
    let reserved;
    try {
      reserved = await options.budget.reserve(procurementId, agentId, amount, `${agentId}:${body.data.idempotency_key}`);
    } catch (error) {
      if (error instanceof BudgetGuardError) return reply.code(400).send({ error: "INVALID_REQUEST" });
      request.log.error({ event: "budget_reserve_failed" }, "could not reserve budget");
      return reply.code(500).send({ error: "INTERNAL_ERROR" });
    }
    if (!reserved.ok) {
      await recordPolicyEvent(db, {
        agentId,
        // 1C: an owner-configured limit is recorded in the event's action column so the audit row says where the limit came from.
        tool: reserved.limit === undefined ? BUDGET_RESERVE_TOOL : `${BUDGET_RESERVE_TOOL}:${reserved.limit.source}:${reserved.limit.kind}`,
        resource,
        result: { decision: "DENY", reasonCode: reserved.code },
        procurementId,
      });
      logDecision("DENY", reserved.code);
      return deny(reserved.code, reserved.limit);
    }
    return reply.code(200).send({
      reservation_id: reserved.reservation.id,
      procurement_id: reserved.reservation.procurementId,
      amount_lkr: reserved.reservation.amountLkr,
      status: reserved.reservation.status,
      repeated: reserved.repeated,
    });
  });

  // The owner for the procurement routes (T1.6, Blueprint 9 item 10). Only the server-side session counts. An
  // Authorization header (an agent credential) is ignored, so an agent can never use these routes. Null means 401.
  const sessionOwner = async (request: FastifyRequest): Promise<string | null> => {
    const ownerId = await getSessionOwnerId(request);
    if (typeof ownerId !== "string" || ownerId === "") return null;
    const owner = await db.query("SELECT id FROM users WHERE id = $1", [ownerId]);
    return owner.rows.length === 1 ? ownerId : null;
  };
  const readBudget = options.getBudget ?? createGetBudget(db);

  // List registered suppliers so the owner UI can select a supplier when submitting a quotation.
  app.get("/api/suppliers", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const rows = await db.query(
      `SELECT id, name, payee_address
       FROM suppliers
       ORDER BY (CASE WHEN payee_address IS NOT NULL AND payee_address <> '' THEN 0 ELSE 1 END), name ASC
       LIMIT 100`,
    );
    return reply.send({
      suppliers: rows.rows.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        payee_address: typeof row.payee_address === "string" ? row.payee_address : null,
      })),
    });
  });

  // List the authenticated owner's procurements along with whether a signed verification receipt exists.
  app.get("/api/procurements", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const rows = await db.query(
      `SELECT p.id, p.description, p.budget::text AS budget_lkr, p.status,
              (SELECT r.id FROM receipts r WHERE r.procurement_id = p.id ORDER BY r.created_at DESC LIMIT 1) AS receipt_id
       FROM procurements p
       WHERE p.owner_id = $1
       ORDER BY (CASE WHEN EXISTS (SELECT 1 FROM receipts r WHERE r.procurement_id = p.id) THEN 0 ELSE 1 END), p.id ASC
       LIMIT 50`,
      [ownerId],
    );
    return reply.send({
      procurements: rows.rows.map((row) => ({
        id: String(row.id),
        description: String(row.description),
        budget_lkr: String(row.budget_lkr),
        status: String(row.status),
        receipt_id: typeof row.receipt_id === "string" ? row.receipt_id : null,
        has_receipt: typeof row.receipt_id === "string",
      })),
    });
  });

  // Create a procurement request (T1.6, Blueprint 4.3, 7). The body is strict (no owner_id, no description); the
  // deadline is written into the description (D30). The procurement row and its audit event are one statement.
  app.post("/api/procurements", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const body = createProcurementRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const { items, quantity, deadline, budget_lkr: budget } = body.data;
    const created = await insertProcurement(db, ownerId, { description: `Buy ${quantity} ${items}. Deliver by ${deadline}.`, budget });
    request.log.info({ event: "procurement_created", owner_id: ownerId }, "procurement created");
    return reply.code(201).send(created);
  });

  // Request, workflow status, quotes, the owner's agent permissions, the decision log and the budget summary
  // (decision D1: no separate feed route). Another owner's or an unknown procurement is the same 404.
  app.get("/api/procurements/:id", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const id = params.data.id.toLowerCase();
    const procurement = await getOwnedProcurement(db, ownerId, id);
    if (procurement === null) return reply.code(404).send({ error: "NOT_FOUND" });
    const [
      quotes,
      summary,
      workflow,
      sourcexHistory,
      escrowLifecycle,
      midnightVerifications,
      permissions,
      decisionLog,
      budgetResult,
    ] = await Promise.all([
      listQuotes(db, ownerId, id),
      settlementSummary(db, ownerId, id),
      getOwnedProcurementWorkflow(db, ownerId, id).catch(() => null),
      listSourceXSearchRuns(db, ownerId, id).catch(() => []),
      getEscrowLifecycle(db, ownerId, id, {
        escrow: options.escrow,
        chain: options.chain,
        transaction: options.transaction,
        onSettlementSucceeded: options.onSettlementSucceeded,
      }).catch(() => undefined),
      listMidnightVerifications(db, ownerId, id).catch(() => []),
      listPermissions(db, ownerId),
      listDecisionLog(db, ownerId, id),
      readBudget(id).then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const }),
      ),
    ]);
    if (!budgetResult.ok) {
      return reply.code(503).send({ error: "BUDGET_UNAVAILABLE", message: "Budget summary is temporarily unavailable." });
    }
    const budgetSummary: BudgetSummary = budgetResult.value;
    const [simResult, quoteAuthenticity] = await Promise.all([
      quotes.length > 0 || summary.actions.length > 0
        ? simulateAction(
            db,
            ownerId,
            {
              procurement_id: id,
              action_type: "ESCROW_LOCK",
              ...(quotes[0] ? { quote_id: quotes[0].id } : {}),
            },
            { integrityKey, escrow: options.escrow, now },
          ).catch(() => null)
        : Promise.resolve(null),
      quotes.length > 0
        ? listProcurementQuoteAuthenticity(db, ownerId, id, now()).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);
    const actionTwinBaseline = simResult?.ok ? simResult.result : undefined;
    const response = procurementDetailResponseSchema.parse({
      procurement,
      quotes,
      permissions,
      decision_log: decisionLog,
      budget: budgetSummary,
      ...summary,
      ...(actionTwinBaseline ? { action_twin: actionTwinBaseline } : {}),
      ...(quoteAuthenticity !== undefined ? { quote_authenticity: quoteAuthenticity } : {}),
      ...(workflow !== null ? { workflow } : {}),
      ...(sourcexHistory.length > 0 ? { sourcex_history: sourcexHistory } : {}),
      ...(escrowLifecycle !== undefined ? { escrow_lifecycle: escrowLifecycle } : {}),
      ...(midnightVerifications.length > 0 ? { midnight_verifications: midnightVerifications } : {}),
    });
    return reply.code(200).send(response);
  });

  // Connected Owner-Controlled AI Procurement Workflow (start, retry, cancel, approve, reject).
  // Strict owner-session-only (agent bearer credentials receive 401); owner isolation enforced (404).
  app.post("/api/procurements/:id/workflow", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = workflowControlRequestSchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await executeWorkflowControl(db, ownerId, params.data.id, body.data, {
      integrityKey,
      escrow: options.escrow,
      budget: options.budget,
      getBudget: readBudget,
      transaction: options.transaction,
      actionTwinExplainer: options.actionTwinExplainer,
      trustRagLlmProvider: options.trustRagLlmProvider,
      now,
      stepTimeoutMs: options.workflowStepTimeoutMs,
      beforeStep: options.workflowBeforeStep,
      skipImmediateOutboxDrain: options.workflowSkipImmediateOutboxDrain,
    });
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    request.log.info(
      { event: "workflow_control", owner_id: ownerId, procurement_id: outcome.workflow.procurement_id, status: outcome.workflow.status },
      "procurement workflow updated",
    );
    return reply.code(200).send({ workflow: outcome.workflow });
  });

  // SourceX AI Live Supplier Discovery (DP02): owner-session-only trigger routed through Policy Gateway
  // (explicit resource:sourcex/search & resource:sourcex/fetch grants, single-use tickets, internal connectors).
  app.post("/api/procurements/:id/sourcex/discover", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = sourceXDiscoverRequestSchema.safeParse(request.body ?? {});
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await runOwnerSourceXDiscovery(db, ownerId, params.data.id, body.data, {
      integrityKey,
      connectors: options.connectors,
      transaction: options.transaction,
      escrow: options.escrow,
      llmExtractor: options.sourcexLlmExtractor,
      now,
    });
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    request.log.info(
      {
        event: "sourcex_discover",
        owner_id: ownerId,
        procurement_id: outcome.run.procurement_id,
        status: outcome.run.status,
        source_mode: outcome.run.source_mode,
        candidates_count: outcome.run.candidates.length,
      },
      "sourcex live discovery recorded",
    );
    return reply.code(200).send({ run: outcome.run, history: outcome.history });
  });

  // ActionTwin AI (AQT2, AQT3, Blueprint §7 addendum): strict owner-session-only, rate-limited,
  // pure read-only digital-twin simulation. Zero DB writes, zero tickets, zero approvals consumed.
  app.post("/api/actions/simulate", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const retryAfter = simulateLimiter.consume(ownerId);
    if (retryAfter > 0) {
      reply.header("Retry-After", String(retryAfter));
      return reply.code(429).send({ error: "TOO_MANY_ATTEMPTS" });
    }
    const body = actionTwinSimulateRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const sim = await simulateAction(db, ownerId, body.data, {
      integrityKey,
      escrow: options.escrow,
      now,
      explainer: options.actionTwinExplainer,
    });
    if (!sim.ok) return reply.code(sim.status).send({ error: sim.error });
    request.log.info(
      {
        event: "action_twin_simulated",
        owner_id: ownerId,
        procurement_id: sim.result.procurement_id,
        action_type: body.data.action_type,
        simulation_outcome: sim.result.simulation_outcome,
        is_hypothetical: sim.result.is_hypothetical,
      },
      "action twin simulated",
    );
    return reply.code(200).send(actionTwinSimulationResultSchema.parse(sim.result));
  });

  // Store a supplier quote for one of the owner's procurements (T1.6, Blueprint 7). quote_data is untrusted supplier
  // data: stored as received, never interpreted. The quote row and its audit event are one statement.
  app.post("/api/quotes", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const body = createQuoteRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const { procurement_id: procurementId, supplier_id: supplierId, amount_lkr: amount, quote_data: quoteData } = body.data;
    if (!(await supplierExists(db, supplierId))) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const stored = await insertQuote(db, ownerId, { procurementId: procurementId.toLowerCase(), supplierId: supplierId.toLowerCase(), amount, quoteData });
    if (stored === null) return reply.code(404).send({ error: "NOT_FOUND" });
    // QuoteShield AI (AQT5): append immutable quote_revisions record on every stored quotation.
    await storeQuoteRevision(db, {
      quoteId: stored.id,
      procurementId: stored.procurement_id,
      supplierId: stored.supplier_id,
      amountLkr: stored.amount,
      quoteData: stored.quote_data,
      now: now(),
    });
    request.log.info({ event: "quote_stored", owner_id: ownerId }, "quote stored");
    return reply.code(201).send(stored);
  });

  app.post("/api/agents/:id/grants", async (request, reply) => {
    // 1. Authenticate: owner session only. No session, no further work.
    let ownerId: string | null;
    try {
      ownerId = await getSessionOwnerId(request);
    } catch {
      ownerId = null;
    }
    if (typeof ownerId !== "string" || ownerId === "") {
      return reply.code(401).send({ error: "UNAUTHENTICATED" });
    }

    // 2. Validate the request. The owner is never read from the body, query or URL.
    const params = paramsSchema.safeParse(request.params);
    const body = createGrantBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const problems = checkScopesForNewGrant(body.data.scopes);
    const expiresAt = new Date(body.data.expires_at);
    if (problems.length > 0) return reply.code(400).send({ error: "INVALID_SCOPES", problems });
    if (!(expiresAt.getTime() > now().getTime())) {
      return reply.code(400).send({ error: "INVALID_REQUEST" });
    }

    // 3. The session owner and the agent must exist.
    const owner = await db.query("SELECT id FROM users WHERE id = $1", [ownerId]);
    if (owner.rows.length !== 1) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const agent = await db.query("SELECT id, owner_id, status FROM agents WHERE id = $1", [params.data.id]);
    if (agent.rows.length !== 1) return reply.code(404).send({ error: "NOT_FOUND" });
    const agentRow = agent.rows[0]!;
    // PR #214: enforce owner isolation for registered agents (legacy agents with owner_id IS NULL stay compatible).
    if (typeof agentRow.owner_id === "string" && agentRow.owner_id !== ownerId) {
      await recordAgentRegistryAudit(db, {
        ownerId,
        agentId: params.data.id.toLowerCase(),
        action: "UNAUTHORIZED_ATTEMPT",
        decision: "DENY",
        detail: { route: "POST /api/agents/:id/grants", reason: "cross_owner_agent_access" },
        now: now(),
      }).catch(() => undefined);
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    if (agentRow.status === "REVOKED") {
      return reply.code(409).send({ error: "AGENT_REVOKED" });
    }

    // 4. Create the grant. The issuer is set here, the tag is computed here.
    const grant = await createGrant(
      db,
      {
        ownerId,
        agentId: params.data.id,
        scopes: body.data.scopes,
        spendLimit: body.data.spend_limit,
        expiresAt,
        issuer: API_GRANT_ISSUER,
        audit: true, // T1.5: the GRANT_CREATE policy_events row is written with the grant
      },
      integrityKey,
    );
    // Log line as well as the policy_events row. No secrets in it.
    request.log.info(
      { event: "grant_created", grant_id: grant.id, agent_id: grant.agent_id, owner_id: grant.owner_id },
      "grant created",
    );
    return reply.code(201).send({
      id: grant.id,
      agent_id: grant.agent_id,
      owner_id: grant.owner_id,
      scopes: grant.scopes,
      spend_limit: grant.spend_limit,
      expires_at: grant.expires_at.toISOString(),
      revoked_at: null,
      issuer: grant.issuer,
    });
  });

  // T2.3, Blueprint 6.5 and 7: the owner submits the wallet signature for one exact purchase action. The owner comes
  // only from the session. On success the action becomes APPROVED and the single-use ticket is returned once (D52).
  app.post("/api/approvals", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const body = approvalRequestSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const result = await approveAction(
      db,
      { ownerId, actionId: body.data.action_id.toLowerCase(), signature: body.data.signature, key: body.data.key },
      now(),
    );
    if (!result.ok) return reply.code(APPROVAL_STATUS[result.code]).send({ error: result.code });
    request.log.info({ event: "approval_recorded", owner_id: ownerId, action_id: body.data.action_id }, "approval recorded");
    return reply.code(200).send({
      action_id: body.data.action_id.toLowerCase(),
      action_hash: result.actionHash,
      status: "APPROVED",
      ticket: result.ticket,
      ticket_expires_at: result.ticketExpiresAt.toISOString(),
    });
  });

  // T1.3a, Blueprint 6.2: execute an evaluated and approved action. The caller is an agent (Authorization header) or
  // the owner session, as in evaluate. The ticket must be bound to that caller. A refused request changes nothing.
  app.post("/api/actions/execute", async (request, reply) => {
    if (options.transaction === undefined) {
      request.log.error({ event: "execute_not_configured" }, "execute needs a transaction option");
      return reply.code(503).send({ error: "EXECUTE_UNAVAILABLE", message: "Action execution is not configured on this server." });
    }
    let caller: { kind: "agent"; agentId: string } | { kind: "owner"; ownerId: string };
    if (request.headers.authorization !== undefined) {
      const auth = await authenticateAgent(request, db);
      if (auth.ok) {
        caller = { kind: "agent", agentId: auth.agentId };
        await db.query("UPDATE agents SET last_activity_at = $2 WHERE id = $1", [auth.agentId, now()]).catch(() => undefined);
      } else if (auth.kind === "AGENT_INACTIVE") return reply.code(403).send({ error: "AGENT_INACTIVE" });
      else return reply.code(401).send({ error: "UNAUTHENTICATED" });
    } else {
      const ownerId = await sessionOwner(request);
      if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
      caller = { kind: "owner", ownerId };
    }
    const body = executeRequestSchema.safeParse(request.body);
    // Only an owner running a release or refund may leave out the ticket (D17): those have none.
    if (!body.success || (body.data.ticket === undefined && caller.kind === "agent")) {
      return reply.code(400).send({ error: "INVALID_REQUEST" });
    }
    const result = await executeAction(
      {
        transaction: options.transaction,
        integrityKey,
        chain: options.chain,
        onSettlementSucceeded: options.onSettlementSucceeded,
        executors: {
          ...DEFAULT_EXECUTORS,
          ...(options.chain === undefined ? {} : createChainExecutors(options.chain)),
          ...(options.connectors === undefined ? {} : createReadExecutors(options.connectors)),
          ...options.executors,
        },
      },
      { caller, actionId: body.data.action_id.toLowerCase(), ticket: body.data.ticket ?? "", signedTx: body.data.signed_tx },
      now(),
    );
    if (!result.ok) {
      request.log.info({ event: "execute_refused", reason_code: result.code, action_id: body.data.action_id }, "execute refused");
      const status = result.code === "INTERNAL_ERROR" ? 500 : result.code === "ACTION_NOT_EXECUTABLE" ? 409 : 403;
      return reply.code(status).send({ error: result.code, message: DENY_MESSAGES[result.code] });
    }
    request.log.info({ event: "execute_outcome", status: result.status, action_id: result.actionId }, "execute outcome");
    // A read action returns its data here and nowhere else. It is supplier content: data, never instructions, so it
    // is wrapped and flagged. It is not stored and not logged.
    const data = result.data === undefined ? {} : { data: { kind: "connector_data", untrusted: true, content: result.data } };
    return reply.code(200).send({ action_id: result.actionId, status: result.status, external_ref: result.externalRef, ...data });
  });

  // Cardano Preprod Escrow Reconciliation & 9-State Lifecycle Status (DP03):
  // Strictly owner-session-only; reconciles EXECUTING/UNKNOWN actions against Preprod and returns authoritative state.
  app.post("/api/procurements/:id/escrow/reconcile", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await reconcileProcurementEscrow(
      db,
      ownerId,
      params.data.id,
      {
        escrow: options.escrow,
        chain: options.chain,
        transaction: options.transaction,
        onSettlementSucceeded: options.onSettlementSucceeded,
      },
      now(),
    );
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    return reply.code(200).send({
      lifecycle: outcome.lifecycle,
      reconciled_count: outcome.reconciled_count,
    });
  });

  // T7.6, Blueprint 6.5, 6.7 and 7: the three escrow prepare endpoints. Owner comes from the session only.
  // Body is strict ({ action_id } only). Each builds an UNSIGNED transaction from the stored action and never submits.
  app.post("/api/escrows", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const body = escrowPrepareBodySchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    if (options.escrowPrepare === undefined) {
      return reply.code(503).send({
        error: "ESCROW_PREPARE_UNAVAILABLE",
        message: "Escrow preparation is not configured on this server.",
      });
    }
    const result = await prepareEscrowLock(db, ownerId, body.data.action_id.toLowerCase(), options.escrowPrepare, now());
    if (!result.ok) return reply.code(result.status).send({ error: result.error });
    request.log.info({ event: "escrow_lock_prepared", owner_id: ownerId, action_id: result.action_id }, "escrow lock prepared");
    return reply.code(200).send({
      action_id: result.action_id,
      action_type: result.action_type,
      unsigned_tx: result.unsigned_tx,
      valid_until: result.valid_until,
      script_address: result.script_address,
    });
  });

  app.post("/api/escrows/:id/release", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = escrowPrepareBodySchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    if (options.escrowPrepare === undefined) {
      return reply.code(503).send({
        error: "ESCROW_PREPARE_UNAVAILABLE",
        message: "Escrow preparation is not configured on this server.",
      });
    }
    const result = await prepareEscrowRelease(
      db,
      ownerId,
      params.data.id.toLowerCase(),
      body.data.action_id.toLowerCase(),
      options.escrowPrepare,
      now(),
    );
    if (!result.ok) return reply.code(result.status).send({ error: result.error });
    request.log.info({ event: "escrow_release_prepared", owner_id: ownerId, action_id: result.action_id }, "escrow release prepared");
    return reply.code(200).send({
      action_id: result.action_id,
      action_type: result.action_type,
      unsigned_tx: result.unsigned_tx,
      valid_until: result.valid_until,
      script_address: result.script_address,
    });
  });

  app.post("/api/escrows/:id/refund", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = escrowPrepareBodySchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    if (options.escrowPrepare === undefined) {
      return reply.code(503).send({
        error: "ESCROW_PREPARE_UNAVAILABLE",
        message: "Escrow preparation is not configured on this server.",
      });
    }
    const result = await prepareEscrowRefund(
      db,
      ownerId,
      params.data.id.toLowerCase(),
      body.data.action_id.toLowerCase(),
      options.escrowPrepare,
      now(),
    );
    if (!result.ok) return reply.code(result.status).send({ error: result.error });
    request.log.info({ event: "escrow_refund_prepared", owner_id: ownerId, action_id: result.action_id }, "escrow refund prepared");
    return reply.code(200).send({
      action_id: result.action_id,
      action_type: result.action_type,
      unsigned_tx: result.unsigned_tx,
      valid_until: result.valid_until,
      script_address: result.script_address,
    });
  });

  // T8.6, Blueprint 6.8 and 7: convenience server wrapper around @seyvixa/verifier using the server's configured
  // trusted fingerprint. Owner-scoped (D27: another owner's receipt answers 404). Independent verification stays the CLI.
  app.get("/api/receipts/:id/verify", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const query = emptyQuerySchema.safeParse(request.query ?? {});
    if (!params.success || !query.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const result = await verifyStoredReceipt(db, ownerId, params.data.id.toLowerCase(), options.receiptVerify);
    if (!result.ok) return reply.code(result.status).send({ error: result.error });
    request.log.info(
      { event: "receipt_verified", owner_id: ownerId, receipt_id: result.receipt_id, verdict: result.report.verdict },
      "receipt verified",
    );
    return reply.code(200).send({
      receipt_id: result.receipt_id,
      verdict: result.report.verdict,
      view: result.report.view,
      fallback_label: result.report.fallbackLabel,
      midnight_note: result.report.midnightNote,
      checks: result.report.checks,
      verification_breakdown: result.verification_breakdown,
      verification_receipt: result.verification_receipt,
      independent_verifier_note: "Server convenience check only; run tools/verifier CLI with your out-of-band fingerprint for independent verification.",
    });
  });

  // T5.5, Blueprint 6.6, 7 and 13: Midnight supplier eligibility verification.
  // Two modes:
  //  1. Without proof: issue a single-use challenge bound to (procurement_id, supplier_id).
  //  2. With proof: verify zero-knowledge proof against challenge, subject binding, and expiry.
  app.post("/api/suppliers/:id/verify", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });

    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const supplierId = params.data.id.toLowerCase();

    // Check if verify proof mode or issue challenge mode
    const rawBody = (request.body as Record<string, unknown>) ?? {};
    if (rawBody.proof !== undefined || rawBody.challenge_id !== undefined) {
      // Verify proof mode
      const parse = verifyProofRequestSchema.safeParse(request.body);
      if (!parse.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
      const result = await verifyProof(db, {
        ownerId,
        supplierId,
        procurementId: parse.data.procurement_id.toLowerCase(),
        challengeId: parse.data.challenge_id.toLowerCase(),
        proof: parse.data.proof,
        verificationDate: parse.data.verification_date,
        now: options.now?.(),
        midnightVerifier: options.midnightVerifier,
        requireLivePreview: options.midnightRequireLivePreview,
      });
      if (result.kind === "BAD_REQUEST") {
        return reply.code(result.status).send({ error: result.reason });
      }
      return reply.code(200).send(result.data);
    } else {
      // Issue challenge mode
      const parse = issueChallengeRequestSchema.safeParse(request.body);
      if (!parse.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
      const result = await issueChallenge(db, {
        ownerId,
        procurementId: parse.data.procurement_id.toLowerCase(),
        supplierId,
        now: options.now?.(),
      });
      if (result.kind === "BAD_REQUEST") {
        return reply.code(result.status).send({ error: result.reason });
      }
      return reply.code(200).send(result.data);
    }
  });

  // PR #214 — AI Agent Registry & Centralized Permission Management (owner session only; agent tokens get 401).
  // Strict owner isolation: cross-owner lookups/mutations return 404 and record an UNAUTHORIZED_ATTEMPT audit entry.
  app.post("/api/agents", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const body = registerAgentBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await registerAgent(db, ownerId, body.data, { transaction: options.transaction, now });
    if (!outcome.ok) return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    request.log.info(
      { event: "agent_registered", owner_id: ownerId, agent_id: outcome.data.agent.id, trace_id: outcome.data.trace_id },
      "agent registered",
    );
    return reply.code(201).send(outcome.data);
  });

  app.get("/api/agents", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const agents = await listOwnerAgents(db, ownerId);
    return reply.code(200).send({ agents });
  });

  app.get("/api/agents/:id", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const agent = await getOwnerAgent(db, ownerId, params.data.id);
    if (!agent) {
      await recordAgentRegistryAudit(db, {
        ownerId,
        agentId: params.data.id.toLowerCase(),
        action: "UNAUTHORIZED_ATTEMPT",
        decision: "DENY",
        detail: { route: "GET /api/agents/:id", reason: "agent_not_found_or_cross_owner" },
        now: now(),
      }).catch(() => undefined);
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
    return reply.code(200).send({ agent });
  });

  app.patch("/api/agents/:id", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = updateAgentBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await updateOwnerAgent(db, ownerId, params.data.id, body.data, { transaction: options.transaction, now });
    if (!outcome.ok) {
      if (outcome.status === 404) {
        await recordAgentRegistryAudit(db, {
          ownerId,
          agentId: params.data.id.toLowerCase(),
          action: "UNAUTHORIZED_ATTEMPT",
          decision: "DENY",
          detail: { route: "PATCH /api/agents/:id", reason: "agent_not_found_or_cross_owner" },
          now: now(),
        }).catch(() => undefined);
      }
      return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    }
    request.log.info(
      { event: "agent_updated", owner_id: ownerId, agent_id: outcome.data.agent.id, trace_id: outcome.data.trace_id },
      "agent updated",
    );
    return reply.code(200).send(outcome.data);
  });

  const handleAgentTransition = (action: "suspend" | "reactivate" | "revoke") => async (request: FastifyRequest, reply: import("fastify").FastifyReply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = agentLifecycleReasonBody.safeParse(request.body ?? {});
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await transitionOwnerAgentStatus(db, ownerId, params.data.id, action, {
      transaction: options.transaction,
      integrityKey,
      now,
      reason: body.data.reason,
    });
    if (!outcome.ok) {
      if (outcome.status === 404) {
        await recordAgentRegistryAudit(db, {
          ownerId,
          agentId: params.data.id.toLowerCase(),
          action: "UNAUTHORIZED_ATTEMPT",
          decision: "DENY",
          detail: { route: `POST /api/agents/:id/${action}`, reason: "agent_not_found_or_cross_owner" },
          now: now(),
        }).catch(() => undefined);
      }
      return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    }
    request.log.info(
      { event: `agent_${action}`, owner_id: ownerId, agent_id: outcome.data.agent.id, trace_id: outcome.data.trace_id },
      `agent ${action}`,
    );
    return reply.code(200).send(outcome.data);
  };

  app.post("/api/agents/:id/suspend", handleAgentTransition("suspend"));
  app.post("/api/agents/:id/reactivate", handleAgentTransition("reactivate"));
  app.post("/api/agents/:id/revoke", handleAgentTransition("revoke"));

  app.get("/api/agents/:id/permissions", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await getOwnerAgentPermissions(db, ownerId, params.data.id, integrityKey, now());
    if (!outcome.ok) {
      if (outcome.status === 404) {
        await recordAgentRegistryAudit(db, {
          ownerId,
          agentId: params.data.id.toLowerCase(),
          action: "UNAUTHORIZED_ATTEMPT",
          decision: "DENY",
          detail: { route: "GET /api/agents/:id/permissions", reason: "agent_not_found_or_cross_owner" },
          now: now(),
        }).catch(() => undefined);
      }
      return reply.code(outcome.status).send({ error: outcome.error, message: outcome.message });
    }
    return reply.code(200).send(outcome.data);
  });

  app.put("/api/agents/:id/permissions", async (request, reply) => {
    const ownerId = await sessionOwner(request);
    if (ownerId === null) return reply.code(401).send({ error: "UNAUTHENTICATED" });
    const params = paramsSchema.safeParse(request.params);
    const body = setAgentPermissionsBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: "INVALID_REQUEST" });
    const outcome = await setOwnerAgentPermissions(db, ownerId, params.data.id, body.data, {
      transaction: options.transaction,
      integrityKey,
      now,
    });
    if (!outcome.ok) {
      if (outcome.status === 404) {
        await recordAgentRegistryAudit(db, {
          ownerId,
          agentId: params.data.id.toLowerCase(),
          action: "UNAUTHORIZED_ATTEMPT",
          decision: "DENY",
          detail: { route: "PUT /api/agents/:id/permissions", reason: "agent_not_found_or_cross_owner" },
          now: now(),
        }).catch(() => undefined);
      }
      return reply.code(outcome.status).send({
        error: outcome.error,
        message: outcome.message,
        ...(outcome.problems ? { problems: outcome.problems } : {}),
      });
    }
    request.log.info(
      { event: "agent_permissions_updated", owner_id: ownerId, agent_id: params.data.id.toLowerCase(), trace_id: outcome.data.trace_id },
      "agent permissions updated",
    );
    return reply.code(200).send(outcome.data);
  });

  return app;
}
