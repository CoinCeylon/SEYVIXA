'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import DataProvenanceBadge, {
  deriveProvenanceFromActionTwin,
  deriveProvenanceFromSourceXRun,
  type ProvenanceState,
} from '../components/ui/DataProvenanceBadge';
import PageHeader from '../components/ui/PageHeader';
import ProcurementSelector from '../components/ui/ProcurementSelector';
import {
  MetricCard,
  ModuleStatusPill,
  NoProcurementState,
  SkeletonLoader,
  Timeline,
} from '../components/ui/Primitives';
import {
  LATEST_SOURCEX_ARENA_REPORT,
  LATEST_TRUST_ARENA_REPORT,
  summarizeIntentGuardForUi,
  deriveTrustRagProvenance,
  describeTrustRagAdvisory,
  readTrustRagAdvisory,
} from '../../lib/ai-panels';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../lib/procurement-context';

interface ModuleCardModel {
  id: string;
  plainLabel: string;
  name: string;
  href: string;
  purpose: string;
  status: 'Active' | 'Idle' | 'Unavailable' | 'Test Harness';
  statusTone: 'success' | 'neutral' | 'warning' | 'info';
  metricLabel: string;
  metricValue: string | null;
  latestActivity: string;
  provenance: ProvenanceState;
  provenanceTimestamp?: string | null;
  provenanceReason?: string | null;
}

type ActivityFilter = 'ALL' | 'SOURCEX' | 'QUOTESHIELD' | 'ACTIONTWIN' | 'INTENTGUARD' | 'TRUSTRAG';

interface ActivityEntry {
  id: string;
  module: ActivityFilter;
  title: string;
  timestamp: string;
  detail?: string;
  badge?: React.ReactNode;
}

export default function AiIntelligenceOverviewPage() {
  const {
    procurementId,
    setProcurementId,
    clearProcurement,
    detail,
    source,
    loading,
    error,
    signedOut,
    refresh,
  } = useActiveProcurement();

  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('ALL');

  const trustArenaPassPct = Math.round(
    (LATEST_TRUST_ARENA_REPORT.passed_scenarios /
      Math.max(1, LATEST_TRUST_ARENA_REPORT.total_scenarios)) *
      100,
  );

  const intentSummary = useMemo(
    () => (detail ? summarizeIntentGuardForUi(detail, source === 'api' ? 'api' : 'mock') : null),
    [detail, source],
  );

  const latestSourceX = detail?.sourcex_history?.[0] ?? null;
  const sourcexProv = deriveProvenanceFromSourceXRun(latestSourceX);
  const actionTwinProv = deriveProvenanceFromActionTwin(detail?.action_twin ?? null);

  const quoteAuth = detail?.quote_authenticity ?? [];
  const verifiedQuotes = quoteAuth.filter((q) => q.status === 'VERIFIED').length;
  const flaggedQuotes = quoteAuth.filter(
    (q) =>
      q.status === 'FAILED' ||
      q.status === 'REVOKED_KEY' ||
      q.status === 'EXPIRED' ||
      q.prompt_injection_detected ||
      q.fraud_signals.length > 0,
  ).length;

  const quoteShieldProv: ProvenanceState = !detail
    ? 'UNAVAILABLE'
    : source === 'api'
      ? quoteAuth.length > 0
        ? 'DETERMINISTIC FALLBACK'
        : 'UNAVAILABLE'
      : 'CACHED';

  const trustRagEvents = useMemo(
    () =>
      (detail?.workflow?.events ?? []).filter((e) => e.step_name === 'TRUST_RAG'),
    [detail],
  );

  // D82: LIVE AI only when the live API reports an advisory TRUST_RAG run that really used a model.
  const trustRagAdvisory = useMemo(
    () => readTrustRagAdvisory(detail?.workflow?.state_snapshot),
    [detail],
  );
  const trustRagProv: ProvenanceState = deriveTrustRagProvenance({
    hasDetail: Boolean(detail),
    source,
    decisionLogCount: detail?.decision_log?.length ?? 0,
    advisory: trustRagAdvisory,
  });

  const intentProv: ProvenanceState = detail ? 'DETERMINISTIC FALLBACK' : 'UNAVAILABLE';

  const modules: ModuleCardModel[] = useMemo(
    () => [
      {
        id: 'sourcex',
        plainLabel: 'Supplier discovery',
        name: 'SourceX AI',
        href: '/ai/sourcex',
        purpose: 'Live supplier discovery, quotation intelligence, and evidence-backed market research.',
        status: latestSourceX ? 'Active' : 'Idle',
        statusTone: latestSourceX ? 'success' : 'neutral',
        metricLabel: 'Candidate Suppliers',
        metricValue: latestSourceX ? `${latestSourceX.candidates.length}` : null,
        latestActivity: latestSourceX
          ? `Run ${latestSourceX.id.slice(0, 8)}… · ${latestSourceX.status} (${latestSourceX.source_mode})`
          : 'No discovery run for active procurement',
        provenance: sourcexProv.state,
        provenanceTimestamp: sourcexProv.timestamp,
        provenanceReason: sourcexProv.reason,
      },
      {
        id: 'quoteshield',
        plainLabel: 'Fraud check',
        name: 'QuoteShield AI',
        href: '/ai/quoteshield',
        purpose: 'Cryptographic Ed25519 quotation verification, tamper detection, and fraud alerts.',
        status: quoteAuth.length > 0 ? 'Active' : 'Idle',
        statusTone: flaggedQuotes > 0 ? 'warning' : quoteAuth.length > 0 ? 'success' : 'neutral',
        metricLabel: 'Verified / Total Quotes',
        metricValue: detail ? `${verifiedQuotes} / ${quoteAuth.length}` : null,
        latestActivity:
          flaggedQuotes > 0
            ? `${flaggedQuotes} quote(s) flagged or invalid`
            : quoteAuth.length > 0
              ? `${verifiedQuotes} server-verified quote(s)`
              : 'No quotes verified yet',
        provenance: quoteShieldProv,
      },
      {
        id: 'actiontwin',
        plainLabel: 'Dry-run preview',
        name: 'ActionTwin AI',
        href: '/ai/actiontwin',
        purpose: 'Read-only digital-twin simulation of budget impact and policy checks prior to execution.',
        status: detail?.action_twin ? 'Active' : 'Idle',
        statusTone: detail?.action_twin ? 'info' : 'neutral',
        metricLabel: 'Dry-Run Verdict',
        metricValue: detail?.action_twin?.simulation_outcome ?? null,
        latestActivity: detail?.action_twin
          ? `Snapshot ${detail.action_twin.snapshot_fingerprint.slice(0, 10)}… (NOT EXECUTED)`
          : 'No dry-run preview yet',
        provenance: actionTwinProv.state,
        provenanceTimestamp: actionTwinProv.timestamp,
        provenanceReason: actionTwinProv.reason,
      },
      {
        id: 'intentguard',
        plainLabel: 'Request check',
        name: 'IntentGuard AI',
        href: '/ai/intentguard',
        purpose: 'Multilingual (EN / TA / SI) procurement intent extraction and budget-constraint checks.',
        status: intentSummary ? 'Active' : 'Idle',
        statusTone: intentSummary ? 'success' : 'neutral',
        metricLabel: 'Extracted Quantity',
        metricValue: intentSummary ? `${intentSummary.qty} units` : null,
        latestActivity: intentSummary
          ? `${intentSummary.lang} · Budget LKR ${intentSummary.maxBudget}`
          : 'No procurement loaded',
        provenance: intentProv,
      },
      {
        id: 'trustrag',
        plainLabel: 'Evidence lookup',
        name: 'TrustRAG',
        href: '/ai/trustrag',
        purpose: 'Authorized knowledge retrieval, evidence grounding, and Gateway decision audit explorer.',
        status: detail ? 'Active' : 'Idle',
        statusTone: detail ? 'success' : 'neutral',
        metricLabel: 'Gateway Decisions',
        metricValue: detail ? `${detail.decision_log.length}` : null,
        latestActivity:
          trustRagAdvisory
            ? describeTrustRagAdvisory(trustRagAdvisory)
            : trustRagEvents.length > 0
              ? `${trustRagEvents.length} TRUST_RAG step event(s) (grant and quote counts, no model call)`
              : detail
              ? `${detail.decision_log.length} gateway decision log entries`
              : 'No procurement loaded',
        provenance: trustRagProv,
      },
      {
        id: 'trustarena',
        plainLabel: 'Security tests',
        name: 'TrustArena',
        href: '/ai/trustarena',
        purpose: 'Offline adversarial benchmark and regression test harness (not an autonomous agent).',
        status: 'Test Harness',
        statusTone: 'info',
        metricLabel: 'Adversarial Pass Rate',
        metricValue: `${LATEST_TRUST_ARENA_REPORT.passed_scenarios}/${LATEST_TRUST_ARENA_REPORT.total_scenarios} (${trustArenaPassPct}%)`,
        latestActivity: `Cached report · SourceX Arena ${LATEST_SOURCEX_ARENA_REPORT.passed_scenarios}/${LATEST_SOURCEX_ARENA_REPORT.total_scenarios}`,
        provenance: 'CACHED',
        provenanceTimestamp: LATEST_TRUST_ARENA_REPORT.executed_at,
      },
    ],
    [
      actionTwinProv,
      detail,
      flaggedQuotes,
      intentProv,
      intentSummary,
      latestSourceX,
      quoteAuth.length,
      quoteShieldProv,
      sourcexProv,
      trustArenaPassPct,
      trustRagEvents.length,
      trustRagProv,
      verifiedQuotes,
    ],
  );

  const activityItems: ActivityEntry[] = useMemo(() => {
    if (!detail) return [];
    const items: ActivityEntry[] = [];

    for (const run of detail.sourcex_history ?? []) {
      const p = deriveProvenanceFromSourceXRun(run);
      items.push({
        id: `sx-${run.id}`,
        module: 'SOURCEX',
        title: `SourceX AI · ${run.status} (${run.candidates.length} candidates)`,
        timestamp: run.created_at,
        detail: `Status: ${run.status} · Mode: ${run.source_mode}`,
        badge: <DataProvenanceBadge state={p.state} timestamp={p.timestamp} />,
      });
    }

    if (detail.action_twin) {
      items.push({
        id: `at-${detail.action_twin.simulation_id}`,
        module: 'ACTIONTWIN',
        title: `ActionTwin AI · ${detail.action_twin.simulation_outcome} (SIMULATED — NOT EXECUTED)`,
        timestamp: detail.action_twin.evaluated_at,
        detail: `Proposed LKR ${detail.action_twin.financial_impact.proposed_expenditure_lkr} · Projected remaining LKR ${detail.action_twin.financial_impact.projected_remaining_lkr}`,
        badge: <DataProvenanceBadge state="SIMULATED" timestamp={detail.action_twin.evaluated_at} />,
      });
    }

    for (const q of detail.quote_authenticity ?? []) {
      items.push({
        id: `qs-${q.quote_id}`,
        module: 'QUOTESHIELD',
        title: `QuoteShield AI · ${q.status} (${q.quote_id.slice(0, 8)}…)`,
        timestamp: q.verified_at,
        detail:
          q.reason_codes.length > 0
            ? `Reason codes: ${q.reason_codes.join(', ')}`
            : `Revision #${q.revision_number} · ${q.fraud_signals.length} fraud signal(s)`,
        badge: <DataProvenanceBadge state={quoteShieldProv} timestamp={q.verified_at} />,
      });
    }

    for (const ev of detail.workflow?.events ?? []) {
      const mod: ActivityFilter =
        ev.step_name === 'INTENT_GUARD'
          ? 'INTENTGUARD'
          : ev.step_name === 'TRUST_RAG'
            ? 'TRUSTRAG'
            : ev.step_name === 'SOURCEX_DISCOVERY'
              ? 'SOURCEX'
              : ev.step_name === 'QUOTESHIELD_VERIFY'
                ? 'QUOTESHIELD'
                : ev.step_name === 'ACTION_TWIN_SIMULATE'
                  ? 'ACTIONTWIN'
                  : 'TRUSTRAG';
      items.push({
        id: `wf-${ev.id}`,
        module: mod,
        title: `${ev.step_name} · ${ev.status}`,
        timestamp: ev.created_at,
        detail: String((ev.detail as Record<string, unknown>)?.summary ?? `Step ${ev.step_name} (${ev.status})`),
      });
    }

    for (const log of detail.decision_log ?? []) {
      items.push({
        id: `dl-${log.id}`,
        module: 'TRUSTRAG',
        title: `Gateway Decision · ${log.decision} (${log.action})`,
        timestamp: log.created_at,
        detail: `${log.reason_code}${log.resource ? ` · ${log.resource}` : ''}`,
      });
    }

    return items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [detail, quoteShieldProv]);

  const filteredActivity =
    activityFilter === 'ALL'
      ? activityItems
      : activityItems.filter((item) => item.module === activityFilter);

  const liveCount = modules.filter((m) => m.provenance === 'LIVE AI').length;

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="AI Intelligence Overview"
          subtitle="Unified control plane for SEYVIXA's six specialized AI modules — scoped transparently to the active procurement and cached TrustArena test artifacts."
          breadcrumbs={[{ label: 'AI Intelligence' }]}
          badge={
            <DataProvenanceBadge
              state={
                !detail
                  ? 'UNAVAILABLE'
                  : liveCount > 0
                    ? 'LIVE AI'
                    : source === 'api'
                      ? 'DETERMINISTIC FALLBACK'
                      : 'CACHED'
              }
            />
          }
        />

        <div
          role="note"
          className="rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground"
        >
          <strong className="text-foreground">Data scope:</strong> SEYVIXA currently scopes live API telemetry to a single active procurement (no cross-procurement list endpoint is exposed). TrustArena cards reflect cached offline benchmark runs.
        </div>

        <ProcurementSelector
          procurementId={procurementId}
          onSelect={setProcurementId}
          onClear={clearProcurement}
          onRefresh={refresh}
          loading={loading}
        />

        {error && !signedOut && <GatewayNotice message={error} onRetry={refresh} />}

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <SkeletonLoader rows={4} />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="AI Modules Registered"
                value="6"
                sublabel="5 runtime modules + 1 test harness"
                provenance="DETERMINISTIC FALLBACK"
              />
              <MetricCard
                label="Modules with Live AI Runs"
                value={`${liveCount}`}
                sublabel="Derived from active procurement runs"
                provenance={liveCount > 0 ? 'LIVE AI' : 'DETERMINISTIC FALLBACK'}
              />
              <MetricCard
                label="Verified Quotations"
                value={detail ? `${verifiedQuotes} / ${quoteAuth.length}` : null}
                sublabel={flaggedQuotes > 0 ? `${flaggedQuotes} flagged or invalid` : 'Zero server-flagged quotes'}
                provenance={quoteShieldProv}
              />
              <MetricCard
                label="TrustArena Benchmark"
                value={`${trustArenaPassPct}%`}
                sublabel={`${LATEST_TRUST_ARENA_REPORT.passed_scenarios}/${LATEST_TRUST_ARENA_REPORT.total_scenarios} adversarial cases passed`}
                provenance="CACHED"
                provenanceTimestamp={LATEST_TRUST_ARENA_REPORT.executed_at}
              />
            </div>

            <section aria-labelledby="ai-modules-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 id="ai-modules-heading" className="text-sm font-semibold text-foreground">
                  AI Intelligence Modules
                </h2>
                <span className="text-xs text-muted-foreground">
                  Each module operates as an independent product workspace
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {modules.map((mod) => (
                  <article
                    key={mod.id}
                    className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-foreground">{mod.plainLabel}</h3>
                            <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                              {mod.name}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {mod.purpose}
                          </p>
                        </div>
                        <ModuleStatusPill label={mod.status} tone={mod.statusTone} />
                      </div>

                      <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          {mod.metricLabel}
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-foreground">
                          {mod.metricValue ?? '—'}
                        </p>
                        <p className="mt-1 truncate text-[11px] text-muted-foreground">
                          {mod.latestActivity}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <DataProvenanceBadge
                        state={mod.provenance}
                        timestamp={mod.provenanceTimestamp}
                        reason={mod.provenanceReason}
                      />
                      <Link
                        href={mod.href}
                        className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Open module <span aria-hidden="true">→</span>
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Observed Provider Provenance (Active Procurement)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Derived strictly from each module&apos;s latest real response metadata — never synthesized from a mock health check.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {modules.map((mod) => (
                  <div
                    key={`prov-${mod.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-foreground">{mod.name}</span>
                    <DataProvenanceBadge
                      state={mod.provenance}
                      timestamp={mod.provenanceTimestamp}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Recent Activity &amp; Execution History
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Real backend events from workflow steps, SourceX runs, ActionTwin snapshots, QuoteShield checks, and Gateway decisions.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter activity by AI module">
                  {(
                    [
                      ['ALL', 'All'],
                      ['SOURCEX', 'SourceX AI'],
                      ['QUOTESHIELD', 'QuoteShield'],
                      ['ACTIONTWIN', 'ActionTwin'],
                      ['INTENTGUARD', 'IntentGuard'],
                      ['TRUSTRAG', 'TrustRAG / Gateway'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActivityFilter(key)}
                      aria-pressed={activityFilter === key}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        activityFilter === key
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <Timeline
                items={filteredActivity.slice(0, 20)}
                emptyMessage="No AI or Gateway activity recorded for the selected filter on this procurement."
              />
            </section>
          </>
        )}
      </div>
    </main>
  );
}
