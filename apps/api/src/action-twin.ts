// ActionTwin AI — Read-Only Deterministic Transaction & Policy Simulation Engine (AQT2, AQT3)
// Blueprint §6.2, §6.4, §6.5, §6.7, §7 addendum, §9, §11, §14.
//
// NON-NEGOTIABLE INVARIANTS:
// 1. PURE READ-ONLY: Executes ONLY SELECT queries with zero FOR UPDATE locks and zero mutations.
// 2. ZERO SIDE EFFECTS: Never creates actions, tickets, budget reservations, policy_events, approvals, or chain txs.
// 3. NEVER AUTHORISES EXECUTION: Returns WOULD_ALLOW / WOULD_REQUIRE_APPROVAL / WOULD_DENY / INDETERMINATE only.
//    Real execution still requires fresh gateway evaluate -> owner approval -> revalidated execute.
// 4. NO LLM OVERRIDE: Optional explainer receives minimized facts/codes only and cannot alter any verdict or check.

import { randomUUID } from "node:crypto";
import {
  ACTION_TWIN_SNAPSHOT_TTL_MS,
  actionHash,
  actionPayloadSchema,
  canonicalize,
  sha256Hex,
  type ActionTwinActionType,
  type ActionTwinCheck,
  type ActionTwinExplanation,
  type ActionTwinFieldDiff,
  type ActionTwinFinancialImpact,
  type ActionTwinLanguage,
  type ActionTwinOutcome,
  type ActionTwinSimulateRequest,
  type ActionTwinSimulationResult,
  type ActionTwinTransactionPreview,
} from "@seyvixa/shared";
import { getBudget } from "@seyvixa/budget";
import { extractTestnetPaymentKeyHash } from "@seyvixa/verifier/chain-reader";
import type { Queryable } from "./agent-auth.ts";
import { APPROVAL_TTL_MS, REFUND_DEADLINE_OFFSET_MS, type EscrowConfig } from "./actions.ts";
import { loadValidGrant } from "./grants.ts";
import { getOwnedProcurement, getOwnerWallet, listPermissions, listQuotes } from "./owner-scope.ts";
import { BUDGET_RESERVE_TOOL, checkPolicy, POLICY_VERSION, toCents } from "./policy.ts";
import { verifyStoredQuoteReadOnly } from "./quote-shield.ts";

export const DEFAULT_DEMO_PAYEE_STUB = "unset";

function centsToLkr(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

function parseQuoteDetails(quoteData: unknown): {
  item: string;
  quantity: number;
  deliveryDays: number | null;
  eligibilityStatus: "eligible" | "ineligible" | "unknown";
  expiresAt: string | null;
} {
  if (typeof quoteData !== "object" || quoteData === null) {
    return { item: "quoted supply", quantity: 1, deliveryDays: null, eligibilityStatus: "unknown", expiresAt: null };
  }
  const qd = quoteData as Record<string, unknown>;
  const item =
    typeof qd.item === "string" && qd.item.trim().length > 0
      ? qd.item.trim()
      : typeof qd.product_name === "string" && qd.product_name.trim().length > 0
        ? qd.product_name.trim()
        : "quoted supply";
  const quantity =
    typeof qd.quantity === "number" && Number.isInteger(qd.quantity) && qd.quantity > 0
      ? qd.quantity
      : 1;
  const deliveryDays =
    typeof qd.delivery_days === "number" && Number.isInteger(qd.delivery_days) && qd.delivery_days > 0
      ? qd.delivery_days
      : null;
  const rawElig = typeof qd.eligibility_status === "string" ? qd.eligibility_status.toLowerCase() : "unknown";
  const eligibilityStatus: "eligible" | "ineligible" | "unknown" =
    rawElig === "eligible" || rawElig === "valid"
      ? "eligible"
      : rawElig === "ineligible" || rawElig === "expired" || rawElig === "invalid"
        ? "ineligible"
        : "unknown";
  const expiresAt = typeof qd.expires_at === "string" ? qd.expires_at : null;
  return { item, quantity, deliveryDays, eligibilityStatus, expiresAt };
}

function deterministicExplanation(params: {
  language: ActionTwinLanguage;
  actionType: ActionTwinActionType;
  outcome: ActionTwinOutcome;
  checks: ActionTwinCheck[];
  requiresNewApproval: boolean;
  isHypothetical: boolean;
  proposedLkr: string;
  remainingLkr: string;
  reasonCodes: string[];
}): ActionTwinExplanation {
  const passed = params.checks.filter((c) => c.status === "PASS").map((c) => c.label);
  const failed = params.checks.filter((c) => c.status === "FAIL").map((c) => `${c.label}: ${c.detail}`);
  const warns = params.checks.filter((c) => c.status === "WARN").map((c) => c.label);

  if (params.language === "ta") {
    const modeLabel = params.isHypothetical ? "கற்பனை (What-If) முன்னோட்டம்" : "நடப்பு நிலை முன்னோட்டம்";
    const summary =
      params.outcome === "WOULD_DENY"
        ? `${modeLabel}: ${params.actionType} செயல் தடுக்கப்படும் (${params.reasonCodes.join(", ") || "விதி மீறல்"}).`
        : params.outcome === "WOULD_REQUIRE_APPROVAL"
          ? `${modeLabel}: ${params.actionType} செயலுக்கு (LKR ${params.proposedLkr}) உரிமையாளர் wallet கையொப்பம் அவசியம்; மீதமுள்ள பட்ஜெட் LKR ${params.remainingLkr}.`
          : params.outcome === "WOULD_ALLOW"
            ? `${modeLabel}: ${params.actionType} (LKR ${params.proposedLkr}) சரிபார்ப்பில் தேறியது; மீதம் LKR ${params.remainingLkr}.`
            : `${modeLabel}: முழுமையான தரவு இல்லாததால் நிலை உறுதியற்றது (${params.reasonCodes.join(", ") || "தரவு குறைவு"}).`;
    return {
      language: "ta",
      summary,
      passed_summary: passed.length > 0 ? `தேறியவை: ${passed.join(", ")}.` : "தேறிய சோதனைகள் எதுவும் இல்லை.",
      failed_summary:
        failed.length > 0
          ? `தோல்வியுற்றவை: ${failed.join(" | ")}`
          : warns.length > 0
            ? `எச்சரிக்கைகள்: ${warns.join(", ")}.`
            : "தடை செய்யும் பிழைகள் இல்லை.",
      next_action: params.requiresNewApproval
        ? "பொருள்/தொகை மாறியதால் புதிய Gateway evaluate மற்றும் உரிமையாளர் wallet கையொப்பம் அவசியம்."
        : params.outcome === "WOULD_REQUIRE_APPROVAL"
          ? "உண்மையான அனுமதிக்கு Policy Gateway evaluate மற்றும் CIP-30 wallet signData மூலம் கையொப்பமிடவும்."
          : params.outcome === "WOULD_ALLOW"
            ? "உண்மையான செயல்பாட்டிற்கு Gateway evaluate → execute வழியைத் தொடரவும் (இந்த முன்னோட்டம் அனுமதி வழங்காது)."
            : "குறைபாடுகளைச் சரிசெய்த பின் மீண்டும் சோதிக்கவும்.",
      source: "deterministic_template",
    };
  }

  if (params.language === "si") {
    const modeLabel = params.isHypothetical ? "උපකල්පිත (What-If) පෙරදසුන" : "වත්මන් තත්ත්ව පෙරදසුන";
    const summary =
      params.outcome === "WOULD_DENY"
        ? `${modeLabel}: ${params.actionType} ක්‍රියාව ප්‍රතික්ෂේප වනු ඇත (${params.reasonCodes.join(", ") || "නීති උල්ලංඝනය"}).`
        : params.outcome === "WOULD_REQUIRE_APPROVAL"
          ? `${modeLabel}: ${params.actionType} (LKR ${params.proposedLkr}) සඳහා හිමිකරුගේ wallet අත්සන අවශ්‍යයි; ඉතිරි අයවැය LKR ${params.remainingLkr}.`
          : params.outcome === "WOULD_ALLOW"
            ? `${modeLabel}: ${params.actionType} (LKR ${params.proposedLkr}) පරීක්ෂාවෙන් සමත් විය; ඉතිරි අයවැය LKR ${params.remainingLkr}.`
            : `${modeLabel}: සම්පූර්ණ දත්ත නොමැති බැවින් තීරණය අවිනිශ්චිතයි.`;
    return {
      language: "si",
      summary,
      passed_summary: passed.length > 0 ? `සමත් පරීක්ෂණ: ${passed.join(", ")}.` : "සමත් පරීක්ෂණ නොමැත.",
      failed_summary:
        failed.length > 0
          ? `අසමත් පරීක්ෂණ: ${failed.join(" | ")}`
          : warns.length > 0
            ? `අවවාද: ${warns.join(", ")}.`
            : "අවහිර කරන දෝෂ නොමැත.",
      next_action: params.requiresNewApproval
        ? "වෙනස්කම් නිසා නව Gateway evaluate සහ හිමිකරුගේ wallet අත්සනක් අවශ්‍ය වේ."
        : params.outcome === "WOULD_REQUIRE_APPROVAL"
          ? "සත්‍ය අනුමැතිය සඳහා Policy Gateway evaluate සහ CIP-30 wallet signData භාවිතා කරන්න."
          : params.outcome === "WOULD_ALLOW"
            ? "සත්‍ය ක්‍රියාත්මක කිරීම සඳහා Gateway evaluate → execute පියවර අනුගමනය කරන්න (මෙම පෙරදසුන අවසර නොදේ)."
            : "දෝෂ නිවැරදි කර නැවත පරීක්ෂා කරන්න.",
      source: "deterministic_template",
    };
  }

  const modeLabel = params.isHypothetical ? "Hypothetical What-If Preview" : "Authoritative Snapshot Preview";
  const summary =
    params.outcome === "WOULD_DENY"
      ? `${modeLabel}: ${params.actionType} for simulated LKR ${params.proposedLkr} would be DENIED (${params.reasonCodes.join(", ") || "policy/validation failure"}).`
      : params.outcome === "WOULD_REQUIRE_APPROVAL"
        ? `${modeLabel}: ${params.actionType} for simulated LKR ${params.proposedLkr} passes deterministic pre-checks and WOULD REQUIRE owner CIP-30 wallet approval (projected remaining budget LKR ${params.remainingLkr}).`
        : params.outcome === "WOULD_ALLOW"
          ? `${modeLabel}: ${params.actionType} for simulated LKR ${params.proposedLkr} WOULD ALLOW under current snapshot (projected remaining budget LKR ${params.remainingLkr}).`
          : `${modeLabel}: ${params.actionType} is INDETERMINATE due to incomplete authoritative state (${params.reasonCodes.join(", ") || "missing prerequisites"}).`;

  return {
    language: "en",
    summary,
    passed_summary: passed.length > 0 ? `Passed: ${passed.join(", ")}.` : "No checks passed.",
    failed_summary:
      failed.length > 0
        ? `Failed: ${failed.join(" | ")}`
        : warns.length > 0
          ? `Warnings (non-blocking or unverified): ${warns.join(", ")}.`
          : "No blocking failures detected in observed snapshot.",
    next_action: params.requiresNewApproval
      ? "Canonical payload differs from stored action — requires fresh POST /api/actions/evaluate and new owner CIP-30 approval."
      : params.outcome === "WOULD_REQUIRE_APPROVAL"
        ? "To execute for real, click Evaluate ESCROW_LOCK from Quote and sign the exact action hash with your registered Cardano wallet."
        : params.outcome === "WOULD_ALLOW"
          ? "Preview only — live execution still runs fresh gateway evaluate → ticket → execute and BudgetGuard locks."
          : "Resolve missing supplier/wallet/lock prerequisites before attempting live evaluation.",
    source: "deterministic_template",
  };
}

export type ActionTwinMinimizedFacts = {
  language: ActionTwinLanguage;
  action_type: ActionTwinActionType;
  simulation_outcome: ActionTwinOutcome;
  reason_codes: string[];
  is_hypothetical: boolean;
  requires_new_approval: boolean;
  passed_checks: string[];
  failed_checks: string[];
  proposed_lkr: string;
  remaining_lkr: string;
};

export type ActionTwinExplanationEnhancer = (
  facts: ActionTwinMinimizedFacts,
) => Promise<Partial<Pick<ActionTwinExplanation, "summary" | "next_action">> & { source: "gemini_live" } | null>;

export type SimulateActionDeps = {
  integrityKey: string;
  escrow?: EscrowConfig;
  now?: () => Date;
  explainer?: ActionTwinExplanationEnhancer;
};

export type SimulateActionResponse =
  | { ok: true; result: ActionTwinSimulationResult }
  | { ok: false; status: 400 | 404 | 500; error: string };

/**
 * Pure read-only simulation of a proposed or hypothetical procurement/settlement action.
 * Zero DB mutations, zero FOR UPDATE locks, zero tickets/nonces/approvals consumed.
 */
export async function simulateAction(
  db: Queryable,
  ownerId: string,
  request: ActionTwinSimulateRequest,
  deps: SimulateActionDeps,
): Promise<SimulateActionResponse> {
  const now = (deps.now ?? (() => new Date()))();
  const evaluatedAtIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + ACTION_TWIN_SNAPSHOT_TTL_MS).toISOString();
  const procId = request.procurement_id.toLowerCase();
  const language: ActionTwinLanguage = request.what_if?.language ?? request.language ?? "en";
  const whatIf = request.what_if ?? {};
  const isHypothetical = Boolean(
    whatIf.quantity !== undefined ||
      whatIf.amount_lkr !== undefined ||
      whatIf.delivery_days !== undefined ||
      whatIf.supplier_id !== undefined ||
      whatIf.supplier_eligibility !== undefined ||
      whatIf.payee_address !== undefined ||
      whatIf.available_budget_lkr !== undefined ||
      whatIf.agent_grant_revoked !== undefined ||
      whatIf.agent_grant_expired !== undefined ||
      whatIf.quote_expired !== undefined ||
      whatIf.escrow_state !== undefined,
  );

  // 1. Authoritative owner-scoped procurement lookup (cross-owner/unknown -> 404)
  const procurement = await getOwnedProcurement(db, ownerId, procId);
  if (procurement === null) {
    return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  // 2. Authoritative quotes, permissions, budget, wallet, stored action & midnight verification (all read-only SELECTs)
  const quotes = await listQuotes(db, ownerId, procId);
  const permissions = await listPermissions(db, ownerId);
  const wallet = await getOwnerWallet(db, ownerId);
  const budget = await getBudget(db, procId);

  let selectedQuote =
    request.quote_id !== undefined
      ? quotes.find((q) => q.id.toLowerCase() === request.quote_id!.toLowerCase()) ?? null
      : quotes[0] ?? null;

  if (request.quote_id !== undefined && selectedQuote === null) {
    return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  // If hypothetical supplier_id is supplied, prefer its quote if present in this procurement or query supplier row read-only
  if (whatIf.supplier_id !== undefined) {
    const altQuote = quotes.find((q) => q.supplier_id.toLowerCase() === whatIf.supplier_id!.toLowerCase());
    if (altQuote) selectedQuote = altQuote;
  }

  let storedAction: {
    id: string;
    procurement_id: string;
    action_type: string;
    status: string;
    action_hash: string;
    canonical_payload: string;
    policy_version: string;
  } | null = null;
  if (request.action_id !== undefined) {
    const actionRes = await db.query(
      "SELECT id, procurement_id, action_type, status, action_hash, canonical_payload, policy_version FROM actions WHERE id = $1 AND owner_id = $2",
      [request.action_id.toLowerCase(), ownerId],
    );
    const row = actionRes.rows[0];
    if (row) {
      storedAction = {
        id: row.id as string,
        procurement_id: row.procurement_id as string,
        action_type: row.action_type as string,
        status: row.status as string,
        action_hash: row.action_hash as string,
        canonical_payload: row.canonical_payload as string,
        policy_version: row.policy_version as string,
      };
    }
  }
  if (request.action_id !== undefined && (storedAction === null || storedAction.procurement_id.toLowerCase() !== procId)) {
    return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  // Also load latest ESCROW_LOCK action for this procurement so release/refund/mutation previews can inspect it
  const latestLockRow = (
    await db.query(
      `SELECT id, procurement_id, owner_id, action_type, canonical_payload, action_hash, status, external_ref, updated_at, policy_version
         FROM actions
        WHERE procurement_id = $1 AND owner_id = $2 AND action_type = 'ESCROW_LOCK'
        ORDER BY updated_at DESC, id DESC
        LIMIT 1`,
      [procId, ownerId],
    )
  ).rows[0] as
    | {
        id: string;
        procurement_id: string;
        owner_id: string;
        action_type: string;
        canonical_payload: string;
        action_hash: string;
        status: string;
        external_ref: string | null;
        policy_version: string;
      }
    | undefined;

  const chainRows = (
    await db.query(
      `SELECT c.kind, c.status, c.tx_hash, c.escrow_utxo_ref, c.action_commitment
         FROM chain_transactions c
         JOIN actions a ON a.external_ref = c.tx_hash
        WHERE a.procurement_id = $1 AND a.owner_id = $2
        ORDER BY c.id`,
      [procId, ownerId],
    )
  ).rows as Array<{
    kind: string;
    status: string;
    tx_hash: string;
    escrow_utxo_ref: string | null;
    action_commitment: string | null;
  }>;

  const settledAction = (
    await db.query(
      `SELECT action_type, status, external_ref
         FROM actions
        WHERE procurement_id = $1 AND owner_id = $2 AND action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')
        ORDER BY updated_at DESC LIMIT 1`,
      [procId, ownerId],
    )
  ).rows[0] as { action_type: string; status: string; external_ref: string | null } | undefined;

  // Determine supplier + registered payee address from authoritative suppliers table (NEVER request-trusted)
  const targetSupplierId = (
    whatIf.supplier_id ??
    selectedQuote?.supplier_id ??
    (storedAction ? (JSON.parse(storedAction.canonical_payload) as { supplier_id?: string }).supplier_id : undefined)
  )?.toLowerCase() ?? null;

  let supplierName: string | null = null;
  let storedPayeeAddress: string | null = null;
  if (targetSupplierId !== null) {
    const supRes = await db.query("SELECT id, name, payee_address FROM suppliers WHERE id = $1", [targetSupplierId]);
    if (supRes.rows[0]) {
      supplierName = String(supRes.rows[0].name);
      storedPayeeAddress = (supRes.rows[0].payee_address as string | null) ?? null;
    }
  }

  // Determine Midnight verification state read-only
  let serverEligibility: "eligible" | "ineligible" | "unknown" = "unknown";
  if (targetSupplierId !== null) {
    const midRes = await db.query(
      `SELECT used_at FROM challenges
        WHERE purpose = 'midnight_proof' AND procurement_id = $1 AND supplier_id = $2
        ORDER BY expires_at DESC LIMIT 1`,
      [procId, targetSupplierId],
    );
    if (midRes.rows[0]?.used_at) {
      serverEligibility = "eligible";
    } else if (selectedQuote) {
      serverEligibility = parseQuoteDetails(selectedQuote.quote_data).eligibilityStatus;
    }
  }

  const effectiveEligibility = whatIf.supplier_eligibility ?? serverEligibility;
  const effectivePayee = whatIf.payee_address ?? storedPayeeAddress;
  const quoteParsed = selectedQuote ? parseQuoteDetails(selectedQuote.quote_data) : null;
  const baseQty = quoteParsed?.quantity ?? 1;
  const effectiveQty = whatIf.quantity ?? baseQty;
  const baseAmountLkr =
    selectedQuote?.amount ??
    (storedAction
      ? ((JSON.parse(storedAction.canonical_payload) as { total_lkr?: string }).total_lkr ?? "0.00")
      : "0.00");
  const effectiveAmountLkr = whatIf.amount_lkr ?? baseAmountLkr;

  // 3. Read-only Policy & Grant Authority check (reuses apps/api/src/policy.ts checkPolicy!)
  const checks: ActionTwinCheck[] = [];
  const reasonCodes: string[] = [];
  const pushCode = (code: string) => {
    if (!reasonCodes.includes(code)) reasonCodes.push(code);
  };

  const isAgentAction = request.action_type === "PROPOSE_PURCHASE" || request.action_type === "BUDGET_RESERVE" || request.action_type === "SUPPLIER_SEARCH" || request.action_type === "QUOTE_READ" || request.action_type === "FILE_READ";
  const targetAgent =
    request.agent_id?.toLowerCase() ??
    (request.action_type === "BUDGET_RESERVE"
      ? permissions.find((p) => p.scopes.includes("budget:reserve"))?.agent_id
      : permissions.find((p) => p.scopes.includes("proposal:prepare") || p.scopes.includes("supplier:search"))?.agent_id) ??
    permissions[0]?.agent_id ??
    null;

  let grantAllows = false;
  let resourceAllows = false;
  if (!isAgentAction) {
    // Owner escrow action: owner session is authenticated; D17 requires approval/tx sig
    grantAllows = true;
    resourceAllows = true;
    checks.push({
      key: "agent_authority",
      label: "Owner Session & Action Authority",
      status: "PASS",
      authority: "DETERMINISTIC_SERVER",
      detail: `Authenticated session owner (${ownerId.slice(0, 8)}...) is authorised to initiate ${request.action_type} (agents are blocked from escrow scopes per D17).`,
    });
    checks.push({
      key: "resource_scope",
      label: "Escrow Resource Scope",
      status: "PASS",
      authority: "DETERMINISTIC_SERVER",
      detail: `Scoped cleanly to owner procurement ${procId.slice(0, 8)}....`,
    });
  } else if (whatIf.agent_grant_revoked) {
    pushCode("GRANT_REVOKED");
    checks.push({
      key: "agent_authority",
      label: "Agent Authority & Grant Integrity",
      status: "FAIL",
      authority: "HYPOTHETICAL_ASSUMPTION",
      reason_code: "GRANT_REVOKED",
      detail: "Hypothetical revocation assumed: gateway would deny with GRANT_REVOKED without modifying DB grant.",
    });
    checks.push({
      key: "resource_scope",
      label: "Tool & Resource Scope",
      status: "FAIL",
      authority: "HYPOTHETICAL_ASSUMPTION",
      reason_code: "GRANT_REVOKED",
      detail: "Blocked because no active grant remains under the hypothetical revocation.",
    });
  } else if (whatIf.agent_grant_expired) {
    pushCode("GRANT_EXPIRED");
    checks.push({
      key: "agent_authority",
      label: "Agent Authority & Grant Integrity",
      status: "FAIL",
      authority: "HYPOTHETICAL_ASSUMPTION",
      reason_code: "GRANT_EXPIRED",
      detail: "Hypothetical grant expiry assumed: gateway would deny with GRANT_EXPIRED.",
    });
    checks.push({
      key: "resource_scope",
      label: "Tool & Resource Scope",
      status: "FAIL",
      authority: "HYPOTHETICAL_ASSUMPTION",
      reason_code: "GRANT_EXPIRED",
      detail: "Blocked because assumed grant expiry prevents tool authorisation.",
    });
  } else if (targetAgent === null) {
    pushCode("GRANT_MISSING");
    checks.push({
      key: "agent_authority",
      label: "Agent Authority & Grant Integrity",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "GRANT_MISSING",
      detail: "No agent grant found for this owner.",
    });
    checks.push({
      key: "resource_scope",
      label: "Tool & Resource Scope",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "GRANT_MISSING",
      detail: "No agent grant available to authorise resource access.",
    });
  } else {
    const resource =
      request.action_type === "BUDGET_RESERVE"
        ? `budget/${procId}`
        : selectedQuote
          ? `quotes/${selectedQuote.id}`
          : `quotes/${procId}`;
    const policyTool = request.action_type === "BUDGET_RESERVE" ? BUDGET_RESERVE_TOOL : request.action_type;
    const params: Record<string, unknown> =
      request.action_type === "BUDGET_RESERVE"
        ? { procurement_id: procId, amount_lkr: effectiveAmountLkr }
        : request.action_type === "PROPOSE_PURCHASE"
          ? { procurement_id: procId, quote_id: selectedQuote?.id, total_lkr: effectiveAmountLkr }
          : { procurement_id: procId };

  // Enforce owner isolation if caller explicitly supplies an agent_id (never probe another owner's agent)
  if (
    request.agent_id !== undefined &&
    !permissions.some((p) => p.agent_id.toLowerCase() === request.agent_id!.toLowerCase())
  ) {
    return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  const policyRes = await checkPolicy(
      db,
      { caller: { kind: "agent", agentId: targetAgent }, tool: policyTool, resource, parameters: params },
      deps.integrityKey,
      now,
    );
    const grantCheck = await loadValidGrant(db, targetAgent, deps.integrityKey, now);
    const grantBelongsToOwner = grantCheck.ok && grantCheck.grant.owner_id === ownerId;

    if (policyRes.decision === "ALLOW" && grantBelongsToOwner) {
      grantAllows = true;
      resourceAllows = true;
      checks.push({
        key: "agent_authority",
        label: "Agent Authority & Grant Integrity",
        status: "PASS",
        authority: "DETERMINISTIC_SERVER",
        detail: `Agent ${targetAgent.slice(0, 8)}... is ACTIVE with valid HMAC-verified owner grant within spend limit LKR ${grantCheck.grant.spend_limit}.`,
      });
      checks.push({
        key: "resource_scope",
        label: "Tool & Resource Scope",
        status: "PASS",
        authority: "DETERMINISTIC_SERVER",
        detail: `Grant permits ${policyTool} on ${resource}.`,
      });
    } else {
      const code =
        policyRes.decision === "DENY"
          ? policyRes.reasonCode
          : !grantBelongsToOwner
            ? "OWNER_MISMATCH"
            : "GRANT_MISSING";
      pushCode(code);
      const isScopeIssue = code === "TOOL_OUT_OF_SCOPE" || code === "RESOURCE_OUT_OF_SCOPE";
      checks.push({
        key: "agent_authority",
        label: "Agent Authority & Grant Integrity",
        status: isScopeIssue ? "PASS" : "FAIL",
        authority: "DETERMINISTIC_SERVER",
        ...(isScopeIssue ? {} : { reason_code: code }),
        detail: isScopeIssue
          ? `Agent ${targetAgent.slice(0, 8)}... holds valid active grant.`
          : `Gateway policy check fails with ${code}.`,
      });
      checks.push({
        key: "resource_scope",
        label: "Tool & Resource Scope",
        status: isScopeIssue || !resourceAllows ? "FAIL" : "PASS",
        authority: "DETERMINISTIC_SERVER",
        reason_code: code,
        detail: `Policy evaluation returned DENY (${code}) for ${resource}.`,
      });
    }
  }

  // 4. Supplier Eligibility (Midnight) check
  const eligibilityFromWhatIf = whatIf.supplier_eligibility !== undefined;
  if (effectiveEligibility === "eligible") {
    checks.push({
      key: "supplier_eligibility",
      label: "Supplier Eligibility (Midnight)",
      status: "PASS",
      authority: eligibilityFromWhatIf ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      detail: eligibilityFromWhatIf
        ? "Hypothetical eligible supplier assumption (simulated — live Midnight check still independent)."
        : "Matched used Midnight challenge on file (fallback Level 2 simulated issuer label applies).",
    });
  } else if (effectiveEligibility === "ineligible") {
    pushCode("SUPPLIER_INELIGIBLE");
    checks.push({
      key: "supplier_eligibility",
      label: "Supplier Eligibility (Midnight)",
      status: "FAIL",
      authority: eligibilityFromWhatIf ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      reason_code: "SUPPLIER_INELIGIBLE",
      detail: "Supplier eligibility is expired or from a non-allowlisted issuer.",
    });
  } else {
    checks.push({
      key: "supplier_eligibility",
      label: "Supplier Eligibility (Midnight)",
      status: "WARN",
      authority: eligibilityFromWhatIf ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      detail: "Supplier eligibility is unknown / unverified via Midnight (simulated fallback).",
    });
  }

  // 5. Quotation Integrity, QuoteShield Ed25519 Verification & Amount Comparison check
  const quoteShieldCheck =
    selectedQuote !== null
      ? await verifyStoredQuoteReadOnly(db, { quoteId: selectedQuote.id, procurementId: procId, now }).catch(() => null)
      : null;
  const quoteShieldResult = quoteShieldCheck?.result ?? null;

  const quoteExpiredByTime =
    (Boolean(quoteParsed?.expiresAt) && !Number.isNaN(Date.parse(quoteParsed!.expiresAt!)) && now.getTime() >= Date.parse(quoteParsed!.expiresAt!)) ||
    quoteShieldResult?.status === "EXPIRED";
  const isQuoteExpired = Boolean(whatIf.quote_expired) || quoteExpiredByTime;
  const amountChangedFromQuote =
    selectedQuote !== null && toCents(effectiveAmountLkr) !== toCents(selectedQuote.amount);

  if (selectedQuote === null && (request.action_type === "PROPOSE_PURCHASE" || request.action_type === "ESCROW_LOCK")) {
    pushCode("QUOTE_MISSING");
    checks.push({
      key: "quotation_integrity",
      label: "Quotation Integrity & QuoteShield",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "QUOTE_MISSING",
      detail: "No stored supplier quotation exists for this procurement.",
    });
  } else if (
    (quoteShieldCheck?.hasSignedRevision || quoteShieldCheck?.supplierHasEnrolledKey) &&
    quoteShieldResult &&
    quoteShieldResult.status !== "VERIFIED"
  ) {
    const qsCode = quoteShieldResult.reason_codes[0] ?? "QUOTE_SIGNATURE_INVALID";
    pushCode(qsCode);
    checks.push({
      key: "quotation_integrity",
      label: "Quotation Integrity & QuoteShield",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: qsCode,
      detail:
        quoteShieldResult.status === "UNSIGNED" && quoteShieldCheck?.supplierHasEnrolledKey
          ? "QuoteShield downgrade blocked: supplier has an enrolled Ed25519 signing key, so unsigned quotations are rejected."
          : `QuoteShield ${quoteShieldResult.status} (${quoteShieldResult.reason_codes.join(", ")}). Signed quotation failed cryptographic or integrity checks.`,
    });
  } else if (isQuoteExpired) {
    pushCode("QUOTE_EXPIRED");
    checks.push({
      key: "quotation_integrity",
      label: "Quotation Integrity & QuoteShield",
      status: "FAIL",
      authority: whatIf.quote_expired ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      reason_code: "QUOTE_EXPIRED",
      detail: "Quotation expiry timestamp has passed (or hypothetical expiry active).",
    });
  } else if (amountChangedFromQuote) {
    pushCode("QUOTE_AMOUNT_MISMATCH");
    checks.push({
      key: "quotation_integrity",
      label: "Quotation Integrity & QuoteShield",
      status: "FAIL",
      authority: whatIf.amount_lkr !== undefined ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      reason_code: "QUOTE_AMOUNT_MISMATCH",
      detail: `Simulated total LKR ${effectiveAmountLkr} does not match stored quote LKR ${selectedQuote!.amount} (D44 forbids amount drift at evaluate).`,
    });
  } else if (quoteShieldResult?.prompt_injection_detected) {
    pushCode("QUOTE_PROMPT_INJECTION_DETECTED");
    checks.push({
      key: "quotation_integrity",
      label: "Quotation Integrity & QuoteShield",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "QUOTE_PROMPT_INJECTION_DETECTED",
      detail: "QuoteShield detected prompt-injection / instruction-smuggling patterns in quotation content.",
    });
  } else {
    checks.push({
      key: "quotation_integrity",
      label: "Quotation Integrity & QuoteShield",
      status: selectedQuote ? "PASS" : "NOT_APPLICABLE",
      authority: "DETERMINISTIC_SERVER",
      detail:
        quoteShieldResult?.status === "VERIFIED"
          ? `QuoteShield VERIFIED Ed25519 rev #${quoteShieldResult.revision_number} (hash ${quoteShieldResult.quote_hash.slice(0, 12)}…, key ${quoteShieldResult.signing_key_id}).`
          : selectedQuote
            ? `Matches stored quote ${selectedQuote.id.slice(0, 8)}... (LKR ${selectedQuote.amount}; unsigned legacy quote).`
            : "Not applicable to settlement-only action.",
    });
  }

  // 6. Exact BigInt Financial Impact & BudgetGuard Read-Only Validation
  const origBudgetCents = toCents(budget.total_budget_lkr);
  const committedCents = toCents(budget.committed_lkr);
  const activeResCents = toCents(budget.reserved_lkr);
  const actualAvailableCents = toCents(budget.remaining_lkr);
  const effectiveAvailableCents =
    whatIf.available_budget_lkr !== undefined ? toCents(whatIf.available_budget_lkr) : actualAvailableCents;

  const proposedCents = toCents(effectiveAmountLkr || "0.00");
  const matchingReservedRow = budget.reservations.find(
    (r) => r.status === "RESERVED" && toCents(r.amount) === proposedCents,
  );
  const existingReservationReused =
    request.action_type !== "BUDGET_RESERVE" && matchingReservedRow !== undefined;

  const additionalHoldCents = existingReservationReused ? 0n : proposedCents;
  const projectedRemainingCents = effectiveAvailableCents - additionalHoldCents;
  const budgetOverflow = additionalHoldCents > effectiveAvailableCents;
  const shortfallCents = budgetOverflow ? additionalHoldCents - effectiveAvailableCents : 0n;
  const utilisationPct =
    origBudgetCents > 0n
      ? Number(((origBudgetCents - (projectedRemainingCents > 0n ? projectedRemainingCents : 0n)) * 10_000n) / origBudgetCents) / 100
      : 0;
  const duplicateReservationWarning =
    request.action_type === "BUDGET_RESERVE" && matchingReservedRow !== undefined;
  const concurrentPressureWarning =
    budget.reservations.filter((r) => r.status === "RESERVED").length > 1 ||
    (activeResCents > 0n && additionalHoldCents > 0n && projectedRemainingCents >= 0n);

  const financialImpact: ActionTwinFinancialImpact = {
    original_budget_lkr: centsToLkr(origBudgetCents),
    committed_lkr: centsToLkr(committedCents),
    active_reservations_lkr: centsToLkr(activeResCents),
    available_budget_lkr: centsToLkr(effectiveAvailableCents),
    proposed_expenditure_lkr: centsToLkr(proposedCents),
    projected_remaining_lkr: centsToLkr(projectedRemainingCents > 0n ? projectedRemainingCents : 0n),
    utilisation_pct: Math.min(1000, Math.max(0, utilisationPct)),
    shortfall_lkr: centsToLkr(shortfallCents),
    existing_reservation_reused: existingReservationReused,
    duplicate_reservation_warning: duplicateReservationWarning,
    budget_overflow: budgetOverflow,
    concurrent_pressure_warning: concurrentPressureWarning,
    amount_changed_from_quote: amountChangedFromQuote,
    currency_label: "Simulated LKR budget — not real money",
  };

  if (budgetOverflow) {
    pushCode("BUDGET_EXCEEDED");
    checks.push({
      key: "budget_validation",
      label: "BudgetGuard Capacity",
      status: "FAIL",
      authority:
        whatIf.available_budget_lkr !== undefined || whatIf.amount_lkr !== undefined
          ? "HYPOTHETICAL_ASSUMPTION"
          : "DETERMINISTIC_SERVER",
      reason_code: "BUDGET_EXCEEDED",
      detail: `Proposed LKR ${centsToLkr(proposedCents)} exceeds available LKR ${centsToLkr(effectiveAvailableCents)} by LKR ${centsToLkr(shortfallCents)}.`,
    });
  } else {
    checks.push({
      key: "budget_validation",
      label: "BudgetGuard Capacity",
      status: duplicateReservationWarning ? "WARN" : "PASS",
      authority: whatIf.available_budget_lkr !== undefined ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      detail: existingReservationReused
        ? `Matches existing RESERVED allocation (${matchingReservedRow!.id.slice(0, 8)}...); projected remaining LKR ${financialImpact.projected_remaining_lkr}.`
        : duplicateReservationWarning
          ? `Matching RESERVED allocation already exists — use matching idempotency key to avoid double-reserving.`
          : `Within available LKR ${financialImpact.available_budget_lkr}; projected remaining LKR ${financialImpact.projected_remaining_lkr}.`,
    });
  }

  // 7. Registered Payee Binding & Bech32 Payment Key Hash Check
  const resolvedPayeeKeyHash =
    typeof effectivePayee === "string" && effectivePayee.trim().length > 0
      ? extractTestnetPaymentKeyHash(effectivePayee.trim())
      : null;
  const payeeSubstituted =
    whatIf.payee_address !== undefined &&
    storedPayeeAddress !== null &&
    whatIf.payee_address.trim() !== storedPayeeAddress.trim();

  if (request.action_type === "BUDGET_RESERVE" || request.action_type === "PROPOSE_PURCHASE") {
    checks.push({
      key: "payee_binding",
      label: "Registered Supplier Payee Binding",
      status: resolvedPayeeKeyHash !== null && !payeeSubstituted ? "PASS" : effectivePayee === null ? "WARN" : "FAIL",
      authority: whatIf.payee_address !== undefined ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      detail:
        payeeSubstituted
          ? "Payee address diverges from registered server supplier record (would fail server-authoritative action build)."
          : resolvedPayeeKeyHash !== null
            ? `Registered Preprod key-hash payee verified (${effectivePayee!.slice(0, 18)}...).`
            : "Supplier has no registered Preprod payee_address yet (required before ESCROW_LOCK).",
    });
  } else if (effectivePayee === null || effectivePayee.trim().length === 0) {
    pushCode("PAYEE_ADDRESS_MISSING");
    checks.push({
      key: "payee_binding",
      label: "Registered Supplier Payee Binding",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "PAYEE_ADDRESS_MISSING",
      detail: "Supplier payee_address is NULL in PostgreSQL — gateway refuses ESCROW_LOCK (D45).",
    });
  } else if (resolvedPayeeKeyHash === null) {
    pushCode("TX_MISMATCH");
    checks.push({
      key: "payee_binding",
      label: "Registered Supplier Payee Binding",
      status: "FAIL",
      authority: whatIf.payee_address !== undefined ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
      reason_code: "TX_MISMATCH",
      detail: "Payee address is not a valid Cardano Preprod payment key-hash address (mainnet/script rejected).",
    });
  } else if (payeeSubstituted) {
    pushCode("TX_MISMATCH");
    checks.push({
      key: "payee_binding",
      label: "Registered Supplier Payee Binding",
      status: "FAIL",
      authority: "HYPOTHETICAL_ASSUMPTION",
      reason_code: "TX_MISMATCH",
      detail: `Hypothetical payee address differs from stored supplier payee (${storedPayeeAddress}) — gateway always binds stored payee and rejects TX_MISMATCH.`,
    });
  } else {
    checks.push({
      key: "payee_binding",
      label: "Registered Supplier Payee Binding",
      status: "PASS",
      authority: "DETERMINISTIC_SERVER",
      detail: `Registered Preprod key-hash payee verified (${resolvedPayeeKeyHash.slice(0, 16)}...).`,
    });
  }

  // 8. Canonical Action Hash, Mutation Detection (§10) & Approval Integrity
  const baselineActionRecord = storedAction ?? (latestLockRow ? {
    ...latestLockRow,
    commitment_salt: null,
    ticket_nonce: null,
    ticket_expires_at: null,
    idempotency_key: null,
    last_error: null,
    updated_at: now,
    reservation_id: null,
  } : null);

  let originalPayloadObj: Record<string, unknown> | null = null;
  let originalActionHash: string | null = baselineActionRecord?.action_hash ?? null;
  if (baselineActionRecord) {
    try {
      originalPayloadObj = JSON.parse(baselineActionRecord.canonical_payload) as Record<string, unknown>;
    } catch {
      originalPayloadObj = null;
    }
  }

  // Build deterministic preview canonical payload when escrow config & payee are available
  let revisedPayloadObj: Record<string, unknown> | null = null;
  let revisedActionHash: string | null = null;
  const fixedEscrowTada = deps.escrow?.amountTada ?? (typeof originalPayloadObj?.escrow_amount_tada === "string" ? originalPayloadObj.escrow_amount_tada : "5.000000");
  const scriptAddr = deps.escrow?.scriptAddress ?? (typeof originalPayloadObj?.escrow_script_address === "string" ? originalPayloadObj.escrow_script_address : null);

  const candidateRefundDeadline =
    typeof originalPayloadObj?.refund_deadline === "string"
      ? originalPayloadObj.refund_deadline
      : new Date(now.getTime() + REFUND_DEADLINE_OFFSET_MS).toISOString();
  const candidateExpiry =
    typeof originalPayloadObj?.expiry === "string"
      ? originalPayloadObj.expiry
      : new Date(now.getTime() + APPROVAL_TTL_MS).toISOString();
  const candidateNonce =
    typeof originalPayloadObj?.nonce === "string"
      ? originalPayloadObj.nonce
      : "00000000000000000000000000000000"; // preview placeholder until gateway evaluate assigns CSPRNG nonce

  if (targetSupplierId !== null && effectivePayee && scriptAddr) {
    const candidatePayload = {
      procurement_id: procId,
      owner_id: ownerId,
      supplier_id: targetSupplierId,
      payee_address: effectivePayee,
      items: [{ description: quoteParsed?.item ?? "guest kits", quantity: effectiveQty }],
      total_lkr: effectiveAmountLkr,
      settlement_asset: "tADA" as const,
      escrow_amount_tada: fixedEscrowTada,
      escrow_script_address: scriptAddr,
      refund_deadline: candidateRefundDeadline,
      expiry: candidateExpiry,
      nonce: candidateNonce,
    };
    const parsedCandidate = actionPayloadSchema.safeParse(candidatePayload);
    if (parsedCandidate.success) {
      revisedPayloadObj = parsedCandidate.data;
      revisedActionHash = actionHash(parsedCandidate.data);
    }
  }

  const changedFields: ActionTwinFieldDiff[] = [];
  if (originalPayloadObj && revisedPayloadObj) {
    const materialKeys = [
      "procurement_id",
      "owner_id",
      "supplier_id",
      "payee_address",
      "total_lkr",
      "escrow_amount_tada",
      "escrow_script_address",
      "refund_deadline",
    ] as const;
    for (const k of materialKeys) {
      const ov = originalPayloadObj[k] !== undefined ? String(originalPayloadObj[k]) : null;
      const rv = revisedPayloadObj[k] !== undefined ? String(revisedPayloadObj[k]) : null;
      if (ov !== rv) {
        changedFields.push({ field: k, original_value: ov, revised_value: rv, material: true });
      }
    }
    const origItem = Array.isArray(originalPayloadObj.items) ? (originalPayloadObj.items[0] as { description?: string; quantity?: number }) : undefined;
    const revItem = Array.isArray(revisedPayloadObj.items) ? (revisedPayloadObj.items[0] as { description?: string; quantity?: number }) : undefined;
    if (origItem?.description !== revItem?.description) {
      changedFields.push({
        field: "items[0].description",
        original_value: origItem?.description ?? null,
        revised_value: revItem?.description ?? null,
        material: true,
      });
    }
    if (String(origItem?.quantity ?? "") !== String(revItem?.quantity ?? "")) {
      changedFields.push({
        field: "items[0].quantity",
        original_value: origItem?.quantity !== undefined ? String(origItem.quantity) : null,
        revised_value: revItem?.quantity !== undefined ? String(revItem.quantity) : null,
        material: true,
      });
    }
  }

  const hashMutated =
    originalActionHash !== null && revisedActionHash !== null && originalActionHash !== revisedActionHash;
  const requiresNewApproval = hashMutated || changedFields.some((f) => f.material);

  // Check existing approval state (read-only!)
  let storedApprovalStatus: "NONE" | "VALID_APPROVED" | "EXPIRED" | "USED" = "NONE";
  if (baselineActionRecord) {
    const appRow = (
      await db.query(
        "SELECT used_at, expires_at FROM approvals WHERE action_hash = $1 AND approver_id = $2 ORDER BY expires_at DESC LIMIT 1",
        [baselineActionRecord.action_hash, ownerId],
      )
    ).rows[0] as { used_at: Date | null; expires_at: Date } | undefined;
    if (appRow) {
      if (appRow.used_at !== null) storedApprovalStatus = "USED";
      else if (appRow.expires_at.getTime() <= now.getTime()) storedApprovalStatus = "EXPIRED";
      else storedApprovalStatus = "VALID_APPROVED";
    }
  }

  let approvalStatusNote =
    "No owner CIP-30 approval exists yet; evaluate and wallet approval required before escrow execution.";
  if (requiresNewApproval) {
    pushCode("PAYLOAD_HASH_MISMATCH");
    approvalStatusNote =
      "Hypothetical/revised canonical payload produces a different SHA-256 hash — existing approvals remain immutable in DB and are NOT revoked by ActionTwin, but cannot bind this modified action (new approval required).";
    checks.push({
      key: "approval_integrity",
      label: "Owner Approval & Wallet Registration",
      status: "FAIL",
      authority: "HYPOTHETICAL_ASSUMPTION",
      reason_code: "PAYLOAD_HASH_MISMATCH",
      detail: approvalStatusNote,
    });
  } else if (storedApprovalStatus === "EXPIRED") {
    pushCode("APPROVAL_EXPIRED");
    approvalStatusNote = "Stored owner approval has expired; fresh evaluation and wallet signature required.";
    checks.push({
      key: "approval_integrity",
      label: "Owner Approval & Wallet Registration",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "APPROVAL_EXPIRED",
      detail: approvalStatusNote,
    });
  } else if (wallet === null && (request.action_type === "ESCROW_LOCK" || request.action_type === "ESCROW_RELEASE" || request.action_type === "ESCROW_REFUND")) {
    pushCode("WALLET_NOT_REGISTERED");
    approvalStatusNote = "Owner Cardano Preprod wallet is not registered in users.payment_key_hash yet.";
    checks.push({
      key: "approval_integrity",
      label: "Owner Approval & Wallet Registration",
      status: "FAIL",
      authority: "DETERMINISTIC_SERVER",
      reason_code: "WALLET_NOT_REGISTERED",
      detail: approvalStatusNote,
    });
  } else {
    if (storedApprovalStatus === "VALID_APPROVED") {
      approvalStatusNote = "Active owner CIP-30 signature matches current canonical action_hash.";
    }
    checks.push({
      key: "approval_integrity",
      label: "Owner Approval & Wallet Registration",
      status: request.action_type === "ESCROW_LOCK" && storedApprovalStatus === "NONE" ? "WARN" : "PASS",
      authority: "DETERMINISTIC_SERVER",
      detail:
        storedApprovalStatus === "VALID_APPROVED"
          ? approvalStatusNote
          : wallet !== null
            ? `Owner Preprod wallet registered (${wallet.payment_key_hash.slice(0, 14)}...); CIP-30 approval will be checked at POST /api/approvals.`
            : "Agent read/proposal actions do not use owner wallet approval.",
    });
  }

  // 9. Cardano Preprod Transaction Conditions Preview (§11)
  const lockChainTx = chainRows.find((c) => c.kind === "ESCROW_LOCK");
  const observedEscrowState: ActionTwinTransactionPreview["escrow_state"] =
    whatIf.escrow_state !== undefined
      ? whatIf.escrow_state
      : settledAction?.status === "SUCCEEDED"
        ? settledAction.action_type === "ESCROW_RELEASE"
          ? "released"
          : "refunded"
        : latestLockRow?.status === "SUCCEEDED" && lockChainTx?.status === "CONFIRMED"
          ? "locked"
          : latestLockRow?.status === "APPROVED"
            ? "approved"
            : latestLockRow?.status === "PENDING_APPROVAL"
              ? "pending_approval"
              : "none";

  let escrowCheckOk = true;
  if (request.action_type === "ESCROW_RELEASE" || request.action_type === "ESCROW_REFUND") {
    if (observedEscrowState !== "locked") {
      escrowCheckOk = false;
      pushCode("ACTION_NOT_EXECUTABLE");
      checks.push({
        key: "escrow_conditions",
        label: "Cardano Escrow Conditions (Preprod)",
        status: "FAIL",
        authority: whatIf.escrow_state !== undefined ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
        reason_code: "ACTION_NOT_EXECUTABLE",
        detail: `${request.action_type} requires a confirmed locked escrow UTxO (observed state: ${observedEscrowState}).`,
      });
    } else if (
      request.action_type === "ESCROW_REFUND" &&
      now.getTime() < Date.parse(candidateRefundDeadline)
    ) {
      escrowCheckOk = false;
      pushCode("ACTION_NOT_EXECUTABLE");
      checks.push({
        key: "escrow_conditions",
        label: "Cardano Escrow Conditions (Preprod)",
        status: "FAIL",
        authority: whatIf.escrow_state !== undefined ? "HYPOTHETICAL_ASSUMPTION" : "DETERMINISTIC_SERVER",
        reason_code: "ACTION_NOT_EXECUTABLE",
        detail: `Refund deadline ${candidateRefundDeadline} has not passed yet; Aiken validator enforces POSIX lower bound > deadline.`,
      });
    }
  }
  if (escrowCheckOk) {
    const conditionsMissingPrereqs =
      (request.action_type === "ESCROW_LOCK" || request.action_type === "ESCROW_RELEASE" || request.action_type === "ESCROW_REFUND") &&
      (!scriptAddr || !wallet?.payment_key_hash || !resolvedPayeeKeyHash);
    checks.push({
      key: "escrow_conditions",
      label: "Cardano Escrow Conditions (Preprod)",
      status: conditionsMissingPrereqs ? "WARN" : "PASS",
      authority: "DETERMINISTIC_SERVER",
      detail: conditionsMissingPrereqs
        ? "Escrow script/buyer/payee prerequisites incomplete — preview shows expected conditions only."
        : `Preprod Plutus V3 buyer-controlled prototype escrow (${fixedEscrowTada} tADA, inline datum commitment, buyer key hash enforced).`,
    });
  }

  const transactionPreview: ActionTwinTransactionPreview = {
    action_type: request.action_type,
    network: "preprod",
    script_address: scriptAddr,
    escrow_amount_tada: fixedEscrowTada,
    settlement_asset: "tADA",
    buyer_key_hash: wallet?.payment_key_hash ?? null,
    supplier_payee_address: effectivePayee ?? null,
    supplier_key_hash: resolvedPayeeKeyHash,
    refund_deadline: candidateRefundDeadline,
    approval_expiry: candidateExpiry,
    required_signer_key_hash: wallet?.payment_key_hash ?? null,
    commitment_status:
      observedEscrowState === "locked" || observedEscrowState === "released" || observedEscrowState === "refunded"
        ? "CONFIRMED_ON_CHAIN"
        : baselineActionRecord !== null
          ? "COMMITTED_IN_ACTION"
          : "COMPUTABLE_AT_EVALUATE",
    escrow_state: observedEscrowState,
    inspection_stage:
      observedEscrowState === "locked" || observedEscrowState === "released" || observedEscrowState === "refunded"
        ? "CONFIRMED_ON_CHAIN"
        : "EXPECTED_CONDITIONS",
    expected_conditions: [
      `Script address (Preprod): ${scriptAddr ?? "unavailable"}`,
      `Fixed demo escrow amount: ${fixedEscrowTada} tADA (never converted from LKR)`,
      `Required buyer signer key hash: ${wallet?.payment_key_hash ?? "owner wallet unregistered"}`,
      `Recipient supplier key hash: ${resolvedPayeeKeyHash ?? "supplier payee missing/invalid"}`,
      request.action_type === "ESCROW_REFUND"
        ? `Refund validity start must exceed deadline ${candidateRefundDeadline}`
        : `Buyer-controlled release pays at least ${fixedEscrowTada} tADA to supplier key hash`,
    ],
    testnet_label: "Cardano testnet — test ADA has no monetary value",
  };

  // 10. Determine strictly deterministic Simulation Outcome
  const hasBlockingFail = checks.some((c) => c.status === "FAIL");
  let simulationOutcome: ActionTwinOutcome;
  if (hasBlockingFail) {
    simulationOutcome = "WOULD_DENY";
  } else if (
    request.action_type === "ESCROW_LOCK" ||
    request.action_type === "ESCROW_RELEASE" ||
    request.action_type === "ESCROW_REFUND"
  ) {
    simulationOutcome =
      !scriptAddr || !wallet?.payment_key_hash || !resolvedPayeeKeyHash
        ? "INDETERMINATE"
        : "WOULD_REQUIRE_APPROVAL";
  } else {
    simulationOutcome = "WOULD_ALLOW";
  }

  // 11. Build minimized deterministic explanation (+ optional non-overriding AI wording)
  let explanation = deterministicExplanation({
    language,
    actionType: request.action_type,
    outcome: simulationOutcome,
    checks,
    requiresNewApproval,
    isHypothetical,
    proposedLkr: financialImpact.proposed_expenditure_lkr,
    remainingLkr: financialImpact.projected_remaining_lkr,
    reasonCodes,
  });

  if (deps.explainer) {
    try {
      const enhanced = await deps.explainer({
        language,
        action_type: request.action_type,
        simulation_outcome: simulationOutcome,
        reason_codes: reasonCodes,
        is_hypothetical: isHypothetical,
        requires_new_approval: requiresNewApproval,
        passed_checks: checks.filter((c) => c.status === "PASS").map((c) => c.label),
        failed_checks: checks.filter((c) => c.status === "FAIL").map((c) => `${c.label} (${c.reason_code ?? "FAIL"})`),
        proposed_lkr: financialImpact.proposed_expenditure_lkr,
        remaining_lkr: financialImpact.projected_remaining_lkr,
      });
      // AI output may ONLY enrich narrative wording when verdict keywords agree; verdict & checks stay deterministic.
      const forbiddenNarrative =
        /(?:\b(?:approved_by_ai|bypass|override|skip\s+approval)\b|\b(?:lkr\s*(?:\/|to|per|=)\s*t?ada|exchange[\s_-]?rate)\b)/i;
      const denyContradiction =
        simulationOutcome === "WOULD_DENY" &&
        /\b(?:would_allow|allow(?:ed)?|proceed\s+directly)\b/i.test(`${enhanced?.summary ?? ""} ${enhanced?.next_action ?? ""}`);
      const approvalContradiction =
        simulationOutcome === "WOULD_REQUIRE_APPROVAL" &&
        /\b(?:would_allow|no\s+approval\s+(?:needed|required))\b/i.test(`${enhanced?.summary ?? ""} ${enhanced?.next_action ?? ""}`);
      if (
        enhanced?.summary &&
        !forbiddenNarrative.test(`${enhanced.summary} ${enhanced.next_action ?? ""}`) &&
        !denyContradiction &&
        !approvalContradiction
      ) {
        explanation = {
          ...explanation,
          summary: enhanced.summary,
          next_action: enhanced.next_action ?? explanation.next_action,
          source: enhanced.source,
        };
      }
    } catch {
      // Fail safe to deterministic template
    }
  }

  // 12. Authoritative Snapshot Fingerprint for TOCTOU / stale detection (§12)
  const snapshotFingerprint = sha256Hex(
    canonicalize({
      policy_version: POLICY_VERSION,
      procurement_status: procurement.status,
      procurement_budget: procurement.budget,
      reservations: budget.reservations.map((r) => `${r.id}:${r.status}:${r.amount}`),
      permissions: permissions.map((p) => `${p.grant_id}:${p.revoked_at ?? ""}:${p.expires_at}:${p.spend_limit}`),
      supplier_payee: storedPayeeAddress ?? "",
      wallet_key_hash: wallet?.payment_key_hash ?? "",
      lock_action: latestLockRow ? `${latestLockRow.id}:${latestLockRow.status}:${latestLockRow.action_hash}` : "",
      settled_action: settledAction ? `${settledAction.action_type}:${settledAction.status}` : "",
    }),
  );

  const ageMs = now.getTime() - Date.parse(evaluatedAtIso);
  const freshnessStatus: "FRESH" | "STALE" = ageMs >= ACTION_TWIN_SNAPSHOT_TTL_MS ? "STALE" : "FRESH";

  const result: ActionTwinSimulationResult = {
    simulation_id: randomUUID(),
    procurement_id: procId,
    action_hash: revisedActionHash ?? originalActionHash,
    original_action_hash: originalActionHash,
    evaluated_at: evaluatedAtIso,
    snapshot_expires_at: expiresAtIso,
    snapshot_ttl_seconds: 120,
    freshness_status: freshnessStatus,
    snapshot_fingerprint: snapshotFingerprint,
    policy_version: POLICY_VERSION,
    is_hypothetical: isHypothetical,
    simulation_mode: "READ_ONLY_PREVIEW",
    simulation_outcome: simulationOutcome,
    context: {
      action_type: request.action_type,
      quote_id: selectedQuote?.id ?? null,
      action_id: storedAction?.id ?? latestLockRow?.id ?? null,
      supplier_id: targetSupplierId,
      supplier_name: supplierName,
      item_description: quoteParsed?.item ?? null,
      quantity: effectiveQty,
    },
    checks,
    reason_codes: reasonCodes,
    financial_impact: financialImpact,
    transaction_preview: transactionPreview,
    changed_fields: changedFields,
    requires_new_approval: requiresNewApproval,
    approval_status_note: approvalStatusNote,
    explanation,
    quote_shield: quoteShieldResult,
    limitations: [
      "Read-only preview only — zero DB writes, zero tickets, zero nonces or approvals consumed, and zero on-chain submissions.",
      "Simulated LKR budget — not real money. Cardano testnet — test ADA has no monetary value and never settles LKR purchases.",
      "Preview validity is 120 seconds (or invalidates immediately if underlying budget, grants, quotes, wallet, or escrow state changes).",
      "Buyer-controlled prototype escrow; Midnight supplier eligibility remains simulated fallback Level 2 unless live Preview proof is verified.",
    ],
  };

  return { ok: true, result };
}
