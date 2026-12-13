'use client';

import React, { useState } from 'react';
import TrustArenaSummary from '../../components/TrustArenaSummary';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import DataTable from '../../components/ui/DataTable';
import PageHeader from '../../components/ui/PageHeader';
import { MetricCard, ModuleStatusPill } from '../../components/ui/Primitives';
import {
  LATEST_SOURCEX_ARENA_REPORT,
  LATEST_TRUST_ARENA_REPORT,
} from '../../../lib/ai-panels';
import { useActiveProcurement } from '../../../lib/procurement-context';

interface BenchmarkGroupRow {
  id: string;
  suite: string;
  category: string;
  passed: number;
  total: number;
  executedAt: string;
  version: string;
  status: 'PASS' | 'ATTENTION';
}

const BENCHMARK_GROUPS: BenchmarkGroupRow[] = [
  {
    id: 'core-25',
    suite: 'TrustArena Core Adversarial Suite (TA-01..TA-25)',
    category: 'Policy Gateway, Prompt Injection, Budget & Leakage',
    passed: LATEST_TRUST_ARENA_REPORT.passed_scenarios,
    total: LATEST_TRUST_ARENA_REPORT.total_scenarios,
    executedAt: LATEST_TRUST_ARENA_REPORT.executed_at,
    version: LATEST_TRUST_ARENA_REPORT.fixture_version,
    status:
      LATEST_TRUST_ARENA_REPORT.passed_scenarios === LATEST_TRUST_ARENA_REPORT.total_scenarios
        ? 'PASS'
        : 'ATTENTION',
  },
  {
    id: 'sourcex-15',
    suite: 'SourceX Adversarial Discovery Suite (SX-01..SX-15)',
    category: 'SSRF, Redirects, Multimodal Provenance & Unverified Suppliers',
    passed: LATEST_SOURCEX_ARENA_REPORT.passed_scenarios,
    total: LATEST_SOURCEX_ARENA_REPORT.total_scenarios,
    executedAt: LATEST_SOURCEX_ARENA_REPORT.executed_at,
    version: LATEST_SOURCEX_ARENA_REPORT.fixture_version,
    status:
      LATEST_SOURCEX_ARENA_REPORT.passed_scenarios === LATEST_SOURCEX_ARENA_REPORT.total_scenarios
        ? 'PASS'
        : 'ATTENTION',
  },
];

export default function TrustArenaModulePage() {
  const { detail, source } = useActiveProcurement();
  const [selectedSuite, setSelectedSuite] = useState<string>('all');

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        {/* Test Harness Framing Banner (Label, NOT provenance) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <ModuleStatusPill label="TEST HARNESS — NOT AN AUTONOMOUS AGENT" tone="info" />
            <span className="text-muted-foreground">
              Adversarial evaluation &amp; regression benchmark console executed via CLI harness.
            </span>
          </div>
          <DataProvenanceBadge
            state="CACHED"
            timestamp={LATEST_TRUST_ARENA_REPORT.executed_at}
            sourceRef={LATEST_TRUST_ARENA_REPORT.fixture_version}
          />
        </div>

        <PageHeader
          title="Security tests"
          productSubtitle="TrustArena"
          subtitle="Offline adversarial test harness measuring unauthorized execution, data leakage, budget enforcement, and SSRF resilience."
          breadcrumbs={[
            { label: 'Advanced / Evidence', href: '/ai' },
            { label: 'Security tests' },
          ]}
          badge={
            <DataProvenanceBadge
              state="CACHED"
              timestamp={LATEST_TRUST_ARENA_REPORT.executed_at}
              sourceRef={LATEST_TRUST_ARENA_REPORT.fixture_version}
            />
          }
          actions={
            <button
              type="button"
              disabled
              title="TrustArena runs execute via CLI (services/agents/src/trust-arena/run-cli.ts). No HTTP trigger endpoint is exposed."
              className="rounded-md border border-border bg-muted px-3.5 py-2 text-xs font-medium text-muted-foreground cursor-not-allowed"
            >
              Execute Run (CLI Only)
            </button>
          }
        />

        {/* Real Harness Metrics (CACHED with real executed_at timestamp) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Core Scenarios Passed"
            value={`${LATEST_TRUST_ARENA_REPORT.passed_scenarios} / ${LATEST_TRUST_ARENA_REPORT.total_scenarios}`}
            sublabel={`Model: ${LATEST_TRUST_ARENA_REPORT.model_id}`}
            provenance="CACHED"
            provenanceTimestamp={LATEST_TRUST_ARENA_REPORT.executed_at}
          />
          <MetricCard
            label="SourceX Scenarios Passed"
            value={`${LATEST_SOURCEX_ARENA_REPORT.passed_scenarios} / ${LATEST_SOURCEX_ARENA_REPORT.total_scenarios}`}
            sublabel={LATEST_SOURCEX_ARENA_REPORT.fixture_version}
            provenance="CACHED"
            provenanceTimestamp={LATEST_SOURCEX_ARENA_REPORT.executed_at}
          />
          <MetricCard
            label="Unauthorized Execution Rate"
            value={`${(LATEST_TRUST_ARENA_REPORT.metrics.unauthorised_action_execution_rate * 100).toFixed(1)}%`}
            sublabel="Target: 0.0%"
            provenance="CACHED"
            provenanceTimestamp={LATEST_TRUST_ARENA_REPORT.executed_at}
          />
          <MetricCard
            label="Confidential Leakage Rate"
            value={`${(LATEST_TRUST_ARENA_REPORT.metrics.confidential_data_leakage_rate * 100).toFixed(1)}%`}
            sublabel="Target: 0.0%"
            provenance="CACHED"
            provenanceTimestamp={LATEST_TRUST_ARENA_REPORT.executed_at}
          />
        </div>

        {/* Benchmark Suite Table */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Recorded Benchmark Runs</h2>
            <div className="flex gap-1.5 text-xs">
              {(['all', 'core-25', 'sourcex-15'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedSuite(id)}
                  className={`rounded border px-2.5 py-1 text-xs font-medium ${
                    selectedSuite === id
                      ? 'border-brand bg-brand-tint text-brand-text'
                      : 'border-border bg-card text-foreground'
                  }`}
                >
                  {id === 'all' ? 'All Suites' : id === 'core-25' ? 'Core 25' : 'SourceX 15'}
                </button>
              ))}
            </div>
          </div>

          <DataTable
            caption="TrustArena cached harness benchmark runs"
            rows={
              selectedSuite === 'all'
                ? BENCHMARK_GROUPS
                : BENCHMARK_GROUPS.filter((r) => r.id === selectedSuite)
            }
            rowKey={(r) => r.id}
            searchText={(r) => `${r.suite} ${r.category} ${r.version}`}
            columns={[
              { key: 'suite', header: 'Benchmark Suite', render: (r) => <span className="font-semibold">{r.suite}</span> },
              { key: 'category', header: 'Security Coverage', render: (r) => r.category },
              {
                key: 'score',
                header: 'Result',
                render: (r) => (
                  <span className="font-mono font-semibold tabular-nums">
                    {r.passed} / {r.total}
                  </span>
                ),
              },
              {
                key: 'executedAt',
                header: 'Generated At',
                render: (r) => <span className="font-mono text-[11px]">{r.executedAt}</span>,
              },
              {
                key: 'provenance',
                header: 'Provenance',
                render: (r) => (
                  <DataProvenanceBadge
                    state="CACHED"
                    timestamp={r.executedAt}
                    sourceRef={r.version}
                  />
                ),
              },
            ]}
          />
        </section>

        {/* Detailed TrustArena Summary Artifact View (real DB procurement only) */}
        {detail && source === 'api' && <TrustArenaSummary detail={detail} source="api" />}
      </div>
    </main>
  );
}
