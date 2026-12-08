import type { QuoteShieldVerificationResult } from '@seyvixa/shared';

export type QuoteShieldVerdict = 'Verified' | 'Suspicious' | 'Invalid' | 'Unverified';

/**
 * Strictly derives one of the 4 distinct QuoteShield verdict states ONLY from server API fields
 * (`status`, `fraud_signals`, `prompt_injection_detected`, `risk_level`, `reason_codes`).
 * Never uses client-side heuristics.
 */
export function deriveQuoteShieldVerdict(item: QuoteShieldVerificationResult): {
  verdict: QuoteShieldVerdict;
  tone: string;
  icon: string;
  explanation: string;
} {
  if (
    item.status === 'FAILED' ||
    item.status === 'REVOKED_KEY' ||
    item.status === 'EXPIRED'
  ) {
    return {
      verdict: 'Invalid',
      tone: 'border-rose-600/40 bg-rose-500/15 text-rose-900 dark:text-rose-200',
      icon: '✕',
      explanation: `Server cryptographic check failed (${item.status}${item.reason_codes.length ? `: ${item.reason_codes.join(', ')}` : ''}).`,
    };
  }
  if (
    item.prompt_injection_detected ||
    item.fraud_signals.length > 0 ||
    item.risk_level === 'HIGH' ||
    item.risk_level === 'CRITICAL' ||
    item.reason_codes.some((c) => /INJECTION|ANOMALY|FRAUD|SUSPICIOUS/i.test(c))
  ) {
    return {
      verdict: 'Suspicious',
      tone: 'border-amber-600/45 bg-amber-500/15 text-amber-950 dark:text-amber-200',
      icon: '⚠',
      explanation: `Server flagged fraud, price anomaly, or prompt-injection signals (${item.fraud_signals.length} signal(s), risk ${item.risk_level}).`,
    };
  }
  if (item.status === 'VERIFIED') {
    return {
      verdict: 'Verified',
      tone: 'border-emerald-600/40 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200',
      icon: '✓',
      explanation: `Ed25519 signature, payee binding, and quote hash verified by server (rev #${item.revision_number}).`,
    };
  }
  return {
    verdict: 'Unverified',
    tone: 'border-stone-500/40 bg-stone-500/10 text-stone-800 dark:text-stone-300',
    icon: '○',
    explanation: `Quotation is unsigned or awaiting cryptographic verification (${item.status}).`,
  };
}
