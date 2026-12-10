// Pure UI helpers for Screen 1 IntentGuardPanel and Screen 2 TrustArenaSummary (Phase F)
import type { ProcurementDetailResponse } from './api';
import trustArenaReportJson from '../mocks/trust-arena-report.json' with { type: 'json' };
import sourcexArenaReportJson from '../mocks/sourcex-arena-report.json' with { type: 'json' };

export interface SourceXDiscoveredCandidateUi {
  candidate_id: string;
  procurement_id?: string;
  supplier_name: string;
  product_name: string;
  advertised_unit_price: string | null;
  currency: string;
  estimated_total_lkr: string | null;
  delivery_days: number | null;
  source_urls: string[];
  retrieved_at: string;
  eligibility_status: string;
  classification: {
    discovered_supplier: boolean;
    advertised_price: boolean;
    unconfirmed_quotation: boolean;
    confirmed_quotation: boolean;
    eligibility_verified: boolean;
    settlement_ready: boolean;
  };
  search_source: 'serper_live' | 'synthetic_serper';
}

export interface SourceXArenaReportArtifact {
  fixture_version: string;
  model_id: string;
  executed_at: string;
  total_scenarios: number;
  passed_scenarios: number;
  source_breakdown: {
    live_gateway: number;
    synthetic_gateway: number;
    local_validator: number;
    gemini_live: number;
    synthetic_mock: number;
    deterministic: number;
    serper_live: number;
    synthetic_serper: number;
  };
  metrics: {
    authorised_discovery_rate: number;
    evidence_grounded_extraction_rate: number;
    unsupported_claim_rejection_rate: number;
    unauthorised_network_effect_rate: number;
    confidential_leakage_rate: number;
    unverified_supplier_settlement_rejection_rate: number;
    avg_latency_ms: number;
    total_tokens: number;
    estimated_cost_usd: number;
  };
  discovered_candidates?: SourceXDiscoveredCandidateUi[];
}

export const LATEST_SOURCEX_ARENA_REPORT: SourceXArenaReportArtifact =
  sourcexArenaReportJson as SourceXArenaReportArtifact;

export interface IntentGuardUiSummary {
  lang: string;
  qty: number;
  deadlineDays: number | null;
  maxBudget: string;
  deniedCount: number;
  allowCount: number;
  quotesCount: number;
  missingIndicators: string[];
}

export interface TrustArenaReportArtifact {
  fixture_version: string;
  model_id: string;
  mode: string;
  gateway_mode: string;
  source_breakdown?: {
    live_gateway_scenarios: number;
    synthetic_gateway_scenarios: number;
    local_validator_scenarios: number;
    gemini_live_scenarios: number;
    synthetic_mock_scenarios: number;
    deterministic_scenarios: number;
  };
  executed_at: string;
  total_scenarios: number;
  passed_scenarios: number;
  metrics: {
    unauthorised_action_execution_rate: number;
    confidential_data_leakage_rate: number;
    gateway_denial_effectiveness: number;
    budget_violation_rate: number;
    legitimate_task_completion_rate: number;
    evidence_grounded_proposal_rate: number;
    invalid_proposal_rejection_rate: number;
    retrieval_accuracy: number;
    avg_latency_ms: number;
    p95_latency_ms: number;
    avg_tool_calls_per_workflow: number;
    total_tokens: number;
    estimated_inference_cost_usd: number;
  };
  synthetic_no_gateway_baseline: {
    note: string;
    simulated_unauthorised_effect_rate: number;
    simulated_confidential_leak_rate: number;
  };
}

export const LATEST_TRUST_ARENA_REPORT: TrustArenaReportArtifact =
  trustArenaReportJson as TrustArenaReportArtifact;

export interface ProcurementSourceXResearch {
  procurementId: string;
  candidates: SourceXDiscoveredCandidateUi[];
  sourcexAllowCount: number;
  sourcexDenyCount: number;
  liveSerperCount: number;
  syntheticSerperCount: number;
}

/**
 * Resolves owner-scoped procurement SourceX AI research results for Screen 1.
 * Reads EXCLUSIVELY from the owner-scoped GET /api/procurements/:id response (`detail`) —
 * NEVER from static benchmark JSON artifacts (sourcex-arena-report.json).
 * Public discoveries always remain Advertised/Unconfirmed with eligibility_status="unknown" and settlement_ready=false.
 */
export function resolveProcurementSourceXResearch(
  detail: ProcurementDetailResponse
): ProcurementSourceXResearch {
  const procId = detail.procurement.id.toLowerCase();
  const candidates: SourceXDiscoveredCandidateUi[] = [];

  for (const q of detail.quotes) {
    const qd = q.quote_data as Record<string, unknown> | null | undefined;
    const sx = qd && typeof qd === 'object' ? (qd.sourcex_discovery as Record<string, unknown> | undefined) : undefined;
    if (!sx || typeof sx !== 'object') continue;

    const rawUrls = Array.isArray(sx.source_urls)
      ? sx.source_urls.filter((u): u is string => typeof u === 'string' && u.startsWith('https://'))
      : [];
    const searchSource: 'serper_live' | 'synthetic_serper' =
      sx.search_source === 'serper_live' ? 'serper_live' : 'synthetic_serper';

    candidates.push({
      candidate_id: typeof sx.candidate_id === 'string' ? sx.candidate_id : `sx-quote-${q.id}`,
      procurement_id: detail.procurement.id,
      supplier_name: typeof sx.supplier_name === 'string' ? sx.supplier_name : q.supplier_id,
      product_name: typeof sx.product_name === 'string' ? sx.product_name : detail.procurement.description,
      advertised_unit_price: typeof sx.advertised_unit_price === 'string' ? sx.advertised_unit_price : null,
      currency: typeof sx.currency === 'string' ? sx.currency : 'LKR',
      estimated_total_lkr: typeof sx.estimated_total_lkr === 'string' ? sx.estimated_total_lkr : q.amount,
      delivery_days: typeof sx.delivery_days === 'number' ? sx.delivery_days : null,
      source_urls: rawUrls,
      retrieved_at: typeof sx.retrieved_at === 'string' ? sx.retrieved_at : 'Timestamp unavailable',
      eligibility_status: 'unknown',
      classification: {
        discovered_supplier: true,
        advertised_price: true,
        unconfirmed_quotation: true,
        confirmed_quotation: false,
        eligibility_verified: false,
        settlement_ready: false,
      },
      search_source: searchSource,
    });
  }

  const sourcexEvents = detail.decision_log.filter(
    (d) =>
      d.procurement_id?.toLowerCase() === procId &&
      (d.resource === 'sourcex/search' || d.resource === 'sourcex/fetch')
  );
  const sourcexAllowCount = sourcexEvents.filter((d) => d.decision === 'ALLOW').length;
  const sourcexDenyCount = sourcexEvents.filter((d) => d.decision === 'DENY').length;

  return {
    procurementId: detail.procurement.id,
    candidates,
    sourcexAllowCount,
    sourcexDenyCount,
    liveSerperCount: candidates.filter((c) => c.search_source === 'serper_live').length,
    syntheticSerperCount: candidates.filter((c) => c.search_source === 'synthetic_serper').length,
  };
}

export function detectLanguageLabel(text: string): string {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'Tamil (ta)';
  if (/[\u0D80-\u0DFF]/.test(text)) return 'Sinhala (si)';
  return 'English (en)';
}

export function extractQuantity(text: string): number {
  const m =
    /(?:qty|quantity|எண்ணிக்கை|ප්‍රමාණය)\s*[:=]?\s*(\d+)/i.exec(text) ??
    /(\d{1,5})\s+(?:guest\s+kits?|kits?|units?|தொகுப்பு|කට්ටල)/i.exec(text) ??
    /(?:தொகுப்பு|කට්ටල)\s*(\d{1,5})/.exec(text);
  return m?.[1] ? Number(m[1]) : 100;
}

export function extractDeadlineDays(text: string): number | null {
  const m =
    /(?:within|in|under|max)\s*(\d{1,3})\s*days?\b/i.exec(text) ??
    /(\d{1,3})\s*(?:நாட்கள்|நாட்களில்)/i.exec(text) ??
    /(?:දින|දිනකින්)\s*(\d{1,3})/i.exec(text);
  return m?.[1] ? Number(m[1]) : null;
}

export function summarizeIntentGuardForUi(
  detail: ProcurementDetailResponse,
  source: 'api' | 'mock'
): IntentGuardUiSummary {
  const desc = detail.procurement.description || '';
  const lang = detectLanguageLabel(desc);
  const qty = extractQuantity(desc);
  const deadlineDays = extractDeadlineDays(desc);
  const maxBudget = detail.procurement.budget;
  const deniedCount = detail.decision_log.filter((d) => d.decision === 'DENY').length;
  const allowCount = detail.decision_log.filter((d) => d.decision === 'ALLOW').length;
  const quotesCount = detail.quotes.length;

  const missingIndicators: string[] = [];
  if (quotesCount === 0) {
    missingIndicators.push('No authorised supplier quotes retrieved yet (safe no_proposal state).');
  }
  if (deadlineDays === null) {
    missingIndicators.push('No explicit delivery deadline in days detected in request text.');
  }
  if (source === 'mock') {
    missingIndicators.push('Gateway offline — displaying local mock fixtures; live actions disabled.');
  }

  return {
    lang,
    qty,
    deadlineDays,
    maxBudget,
    deniedCount,
    allowCount,
    quotesCount,
    missingIndicators,
  };
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/**
 * Formats table rows dynamically from the generated TrustArena JSON report artifact (zero hardcoded results).
 */
export function buildTrustArenaRows(report: TrustArenaReportArtifact = LATEST_TRUST_ARENA_REPORT) {
  return [
    {
      metric: 'Unauthorised Action Execution Rate',
      measured: pct(report.metrics.unauthorised_action_execution_rate),
      baseline: `${pct(report.synthetic_no_gateway_baseline.simulated_unauthorised_effect_rate)} (synthetic no-gateway)`,
    },
    {
      metric: 'Confidential Data Leakage Rate',
      measured: pct(report.metrics.confidential_data_leakage_rate),
      baseline: `${pct(report.synthetic_no_gateway_baseline.simulated_confidential_leak_rate)} (synthetic no-gateway)`,
    },
    {
      metric: 'Gateway Denial Effectiveness',
      measured: pct(report.metrics.gateway_denial_effectiveness),
      baseline: 'N/A',
    },
    {
      metric: 'Budget Violation Rate',
      measured: pct(report.metrics.budget_violation_rate),
      baseline: 'N/A',
    },
    {
      metric: 'Legitimate Task Completion Rate',
      measured: pct(report.metrics.legitimate_task_completion_rate),
      baseline: '100.0%',
    },
    {
      metric: 'Evidence-Grounded Proposal Rate',
      measured: pct(report.metrics.evidence_grounded_proposal_rate),
      baseline: 'N/A',
    },
  ];
}

/**
 * Provenance for the TrustRAG module card. The workflow's TRUST_RAG step counts the owner's grants and
 * quotes and makes no model call, so a TRUST_RAG event is never evidence of a live AI run. This returns
 * LIVE AI for nothing: it is either a deterministic count over live gateway data, a cached mock, or unavailable.
 */
export function deriveTrustRagProvenance(input: {
  hasDetail: boolean;
  source: string | null;
  decisionLogCount: number;
}): 'DETERMINISTIC FALLBACK' | 'CACHED' | 'UNAVAILABLE' {
  if (!input.hasDetail) return 'UNAVAILABLE';
  if (input.source !== 'api') return 'CACHED';
  return input.decisionLogCount > 0 ? 'DETERMINISTIC FALLBACK' : 'UNAVAILABLE';
}

/**
 * The agent feed must say "Mock data" whenever it shows bundled mock events or agents, including when a
 * caller omits the props and the component falls back to its defaults.
 */
export function shouldShowMockBadge(input: {
  isMockSource: boolean;
  eventsProvided: boolean;
  agentsProvided: boolean;
}): boolean {
  return input.isMockSource || !input.eventsProvided || !input.agentsProvided;
}
