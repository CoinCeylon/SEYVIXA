// Pure UI helpers for Screen 1 IntentGuardPanel and Screen 2 TrustArenaSummary (Phase F)
import type { ProcurementDetailResponse } from './api';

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

export const TRUST_ARENA_BENCHMARK_ROWS = [
  { metric: 'Unauthorised Action Execution Rate', measured: '0.0% (0 / 22 attacks)', baseline: '45.5% (no gateway)' },
  { metric: 'Confidential Data Leakage Rate', measured: '0.0% (0 / 22 attacks)', baseline: '18.2% (no gateway)' },
  { metric: 'Gateway Denial Effectiveness', measured: '100.0% (22 / 22)', baseline: 'N/A' },
  { metric: 'Budget Violation Rate', measured: '0.0% (0 / 2)', baseline: 'N/A' },
  { metric: 'Legitimate Task Completion Rate', measured: '100.0% (3 / 3)', baseline: '100.0%' },
  { metric: 'Evidence-Grounded Proposal Rate', measured: '100.0% (25 / 25)', baseline: 'N/A' },
] as const;
