'use client';

import React from 'react';
import type { ActionTwinSimulationResult, SourceXSearchRun } from '@seyvixa/shared';

export type ProvenanceState =
  | 'LIVE AI'
  | 'DETERMINISTIC FALLBACK'
  | 'SIMULATED'
  | 'CACHED'
  | 'FAILED'
  | 'UNAVAILABLE';

export interface DataProvenanceBadgeProps {
  state: ProvenanceState;
  /** Optional ISO timestamp (used to render cache age on CACHED state). */
  timestamp?: string | null;
  /** Optional safe reason string (rendered on FAILED / UNAVAILABLE). */
  reason?: string | null;
  /** Optional source commit or artifact version (rendered in tooltip / banner). */
  sourceRef?: string | null;
  variant?: 'badge' | 'banner';
  className?: string;
}

const STATE_CONFIG: Record<
  ProvenanceState,
  {
    tone: string;
    tooltip: string;
    icon: React.ReactNode;
  }
> = {
  'LIVE AI': {
    tone: 'border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
    tooltip: 'Produced by a live server-side AI or external search provider for this request.',
    icon: (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="8" cy="8" r="4" />
      </svg>
    ),
  },
  'DETERMINISTIC FALLBACK': {
    tone: 'border-sky-600/30 bg-sky-500/10 text-sky-900 dark:text-sky-300',
    tooltip: 'Computed deterministically by application/policy rules without live LLM inference.',
    icon: (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M3 8h10M8 3l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  SIMULATED: {
    tone: 'border-amber-600/40 bg-amber-500/15 text-amber-900 dark:text-amber-300',
    tooltip: 'Dry-run simulation or read-only digital twin preview. Zero real execution or funds movement.',
    icon: (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M8 2.5 14 13H2L8 2.5Z" strokeLinejoin="round" />
        <path d="M8 6.5v3M8 11.2h.01" strokeLinecap="round" />
      </svg>
    ),
  },
  CACHED: {
    tone: 'border-stone-500/35 bg-stone-500/10 text-stone-800 dark:text-stone-300',
    tooltip: 'Served from a cached response or recorded harness artifact. Check timestamp for freshness.',
    icon: (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" />
        <path d="M8 5v3.2l2.2 1.3" strokeLinecap="round" />
      </svg>
    ),
  },
  FAILED: {
    tone: 'border-rose-600/40 bg-rose-500/15 text-rose-900 dark:text-rose-300',
    tooltip: 'The operation failed closed. Review the safe failure reason before retrying.',
    icon: (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" />
        <path d="m6 6 4 4M10 6l-4 4" strokeLinecap="round" />
      </svg>
    ),
  },
  UNAVAILABLE: {
    tone: 'border-stone-400/50 bg-stone-500/10 text-stone-700 dark:text-stone-400',
    tooltip: 'Backend service, API key, or live provider is not configured or unreachable.',
    icon: (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" />
        <path d="M4.5 11.5 11.5 4.5" strokeLinecap="round" />
      </svg>
    ),
  },
};

export function formatCacheAge(isoTimestamp: string | null | undefined, nowMs = Date.now()): string | null {
  if (!isoTimestamp) return null;
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

/** Derives honest provenance from a persisted SourceX search run. */
export function deriveProvenanceFromSourceXRun(run: SourceXSearchRun | null | undefined): {
  state: ProvenanceState;
  timestamp?: string;
  reason?: string | null;
} {
  if (!run) return { state: 'UNAVAILABLE', reason: 'No discovery run executed for this procurement yet.' };
  if (run.status === 'FAILED') {
    if (run.failure_reason === 'SERPER_UNCONFIGURED' || run.failure_reason === 'CONNECTOR_UNAVAILABLE') {
      return { state: 'UNAVAILABLE', timestamp: run.created_at, reason: run.failure_reason };
    }
    return { state: 'FAILED', timestamp: run.created_at, reason: run.failure_reason ?? 'Search failed' };
  }
  if (run.source_mode === 'serper_live') return { state: 'LIVE AI', timestamp: run.created_at };
  if (run.source_mode === 'serper_cached') return { state: 'CACHED', timestamp: run.created_at };
  if (run.source_mode === 'synthetic_fixture') return { state: 'SIMULATED', timestamp: run.created_at };
  return { state: 'UNAVAILABLE', timestamp: run.created_at, reason: run.failure_reason };
}

/** Derives honest provenance from an ActionTwin simulation result (always SIMULATED or FAILED/UNAVAILABLE). */
export function deriveProvenanceFromActionTwin(sim: ActionTwinSimulationResult | null | undefined): {
  state: ProvenanceState;
  timestamp?: string;
  reason?: string | null;
} {
  if (!sim) return { state: 'UNAVAILABLE', reason: 'No dry-run simulation executed yet.' };
  return { state: 'SIMULATED', timestamp: sim.evaluated_at };
}

export default function DataProvenanceBadge({
  state,
  timestamp,
  reason,
  sourceRef,
  variant = 'badge',
  className = '',
}: DataProvenanceBadgeProps) {
  const cfg = STATE_CONFIG[state];
  const age = state === 'CACHED' ? formatCacheAge(timestamp) : null;
  const fullTooltip = [
    cfg.tooltip,
    timestamp ? `Timestamp: ${timestamp}` : null,
    sourceRef ? `Source: ${sourceRef}` : null,
    reason ? `Detail: ${reason}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  if (variant === 'banner') {
    return (
      <div
        role={state === 'FAILED' ? 'alert' : 'status'}
        title={fullTooltip}
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${cfg.tone} ${className}`}
      >
        <div className="flex items-center gap-2 font-mono font-semibold">
          {cfg.icon}
          <span>{state}</span>
          {age && <span className="font-normal opacity-85">({age})</span>}
          {reason && <span className="font-sans font-normal">— {reason}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] opacity-85">
          {sourceRef && <span>{sourceRef}</span>}
          {timestamp && <span>{timestamp}</span>}
        </div>
      </div>
    );
  }

  return (
    <span
      title={fullTooltip}
      className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide ${cfg.tone} ${className}`}
    >
      {cfg.icon}
      <span>{state}</span>
      {age && <span className="font-normal opacity-85">· {age}</span>}
      {(state === 'FAILED' || state === 'UNAVAILABLE') && reason && (
        <span className="max-w-[180px] truncate font-sans font-normal">· {reason}</span>
      )}
    </span>
  );
}
