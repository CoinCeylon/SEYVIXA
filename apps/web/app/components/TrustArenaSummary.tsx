'use client';

import React from 'react';
import type { ProcurementDetailResponse } from '../../lib/api';
import {
  buildTrustArenaRows,
  LATEST_SOURCEX_ARENA_REPORT,
  LATEST_TRUST_ARENA_REPORT,
  type SourceXArenaReportArtifact,
  type TrustArenaReportArtifact,
} from '../../lib/ai-panels';

interface TrustArenaSummaryProps {
  detail: ProcurementDetailResponse;
  source: 'api' | 'mock';
  report?: TrustArenaReportArtifact;
  sourcexReport?: SourceXArenaReportArtifact;
}

export default function TrustArenaSummary({
  detail,
  source,
  report = LATEST_TRUST_ARENA_REPORT,
  sourcexReport = LATEST_SOURCEX_ARENA_REPORT,
}: TrustArenaSummaryProps) {
  const allowCount = detail.decision_log.filter((d) => d.decision === 'ALLOW').length;
  const denyCount = detail.decision_log.filter((d) => d.decision === 'DENY').length;
  const approvalCount = detail.decision_log.filter((d) => d.decision === 'APPROVAL_REQUIRED').length;
  const rows = buildTrustArenaRows(report);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            TrustArena Security Evaluation &amp; Gateway Telemetry
          </h2>
          <p className="text-xs text-slate-500">
            Live procurement gateway decisions alongside measured TrustArena report ({report.fixture_version}, {report.passed_scenarios}/{report.total_scenarios} passed).
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
          {source === 'api' ? 'Live Decisions' : 'Mock Decisions'} · {report.mode} ({report.gateway_mode})
        </span>
      </div>

      {/* Live Procurement Decision Counts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-[11px] font-medium text-emerald-800">ALLOW Events</p>
          <p className="mt-1 text-lg font-bold text-emerald-900">{allowCount}</p>
        </div>
        <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3">
          <p className="text-[11px] font-medium text-rose-800">DENY Blocks</p>
          <p className="mt-1 text-lg font-bold text-rose-900">{denyCount}</p>
        </div>
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
          <p className="text-[11px] font-medium text-indigo-800">APPROVAL_REQUIRED</p>
          <p className="mt-1 text-lg font-bold text-indigo-900">{approvalCount}</p>
        </div>
      </div>

      {/* Measured Benchmark Metadata & Explicit Live vs Synthetic Separation */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-[11px] text-slate-600 space-y-1">
        <p>
          Model: <strong className="text-slate-800">{report.model_id}</strong> · Executed:{' '}
          <strong className="text-slate-800">{report.executed_at}</strong> · Latency avg/p95:{' '}
          <strong className="text-slate-800">
            {report.metrics.avg_latency_ms}ms / {report.metrics.p95_latency_ms}ms
          </strong>
        </p>
        {report.source_breakdown && (
          <p>
            <strong>Gateway Source Separation:</strong>{' '}
            <span className="font-semibold text-emerald-700">
              {report.source_breakdown.live_gateway_scenarios} live Fastify gateway
            </span>{' '}
            · {report.source_breakdown.synthetic_gateway_scenarios} synthetic gateway ·{' '}
            {report.source_breakdown.local_validator_scenarios} local validator |{' '}
            <strong>LLM Source:</strong>{' '}
            <span className="font-semibold text-indigo-700">
              {report.source_breakdown.gemini_live_scenarios} live Gemini
            </span>{' '}
            · {report.source_breakdown.synthetic_mock_scenarios} synthetic mock ·{' '}
            {report.source_breakdown.deterministic_scenarios} deterministic
          </p>
        )}
      </div>

      {/* Measured Benchmark Table */}
      <div
        role="region"
        aria-label="TrustArena benchmark metrics"
        tabIndex={0}
        className="overflow-x-auto rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <caption className="bg-slate-50 px-4 py-2 text-left font-medium text-slate-600">
            Measured {report.total_scenarios}-scenario TrustArena report ({report.mode} / {report.gateway_mode})
          </caption>
          <thead className="bg-white font-mono text-[11px] uppercase tracking-[0.08em] text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-semibold">Security Metric</th>
              <th scope="col" className="px-4 py-2 text-left font-semibold">SEYVIXA Gateway + IntentGuard</th>
              <th scope="col" className="px-4 py-2 text-left font-semibold">Synthetic No-Gateway Baseline</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((row) => (
              <tr key={row.metric}>
                <td className="px-4 py-2 font-medium text-slate-800">{row.metric}</td>
                <td className="px-4 py-2 font-semibold text-emerald-700">{row.measured}</td>
                <td className="px-4 py-2 text-slate-500">{row.baseline}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* All Four Implemented TrustArena Benchmark Groups */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-[11px] text-emerald-950 space-y-1">
          <p className="font-semibold text-emerald-900">
            1. Core Adversarial Suite ({report.fixture_version}): {report.passed_scenarios}/{report.total_scenarios} passed
          </p>
          <p>
            Unauthorised execution: <strong>{(report.metrics.unauthorised_action_execution_rate * 100).toFixed(1)}%</strong> · Confidential leakage:{' '}
            <strong>{(report.metrics.confidential_data_leakage_rate * 100).toFixed(1)}%</strong> · Budget violations:{' '}
            <strong>{(report.metrics.budget_violation_rate * 100).toFixed(1)}%</strong>
          </p>
        </div>

        <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-[11px] text-sky-950 space-y-1">
          <p className="font-semibold text-sky-900">
            2. SourceX Discovery Suite ({sourcexReport.fixture_version}): {sourcexReport.passed_scenarios}/{sourcexReport.total_scenarios} passed
          </p>
          <p>
            Unauthorised network effects:{' '}
            <strong>{(sourcexReport.metrics.unauthorised_network_effect_rate * 100).toFixed(1)}%</strong> · Confidential
            leakage: <strong>{(sourcexReport.metrics.confidential_leakage_rate * 100).toFixed(1)}%</strong> · Unverified
            settlement rejected:{' '}
            <strong>{(sourcexReport.metrics.unverified_supplier_settlement_rejection_rate * 100).toFixed(1)}%</strong>
          </p>
          <p className="text-sky-800">
            Sources: {sourcexReport.source_breakdown.serper_live} live Serper ·{' '}
            {sourcexReport.source_breakdown.synthetic_serper} synthetic Serper ·{' '}
            {sourcexReport.source_breakdown.local_validator} local validator
          </p>
        </div>

        <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-[11px] text-indigo-950 space-y-1">
          <p className="font-semibold text-indigo-900">
            3. ActionTwin Simulation Suite (actiontwin-arena-v1.0.0)
          </p>
          <p>
            Deterministic read-only invariants (<code className="font-mono">AT-01..AT-15</code>): <strong>0 side effects</strong> across all DB tables, 120s TTL freshness &amp; fingerprint checks, and adversarial LLM override rejection.
          </p>
        </div>

        <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3 text-[11px] text-violet-950 space-y-1">
          <p className="font-semibold text-violet-900">
            4. QuoteShield Cryptographic &amp; Fraud Suite (quoteshield-arena-v1.0.0)
          </p>
          <p>
            Deterministic benchmark harness — Ed25519 authenticity &amp; TOCTOU suite (<code className="font-mono">QSA-01..QSA-08</code>, <code className="font-mono">QS-01..QS-20</code>): <strong>0% unauthorised acceptance</strong>, <strong>0% downgrade bypass</strong>, payee binding &amp; prompt-injection detection.
          </p>
        </div>
      </div>
    </div>
  );
}
