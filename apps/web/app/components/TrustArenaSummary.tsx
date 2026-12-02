'use client';

import React from 'react';
import type { ProcurementDetailResponse } from '../../lib/api';
import { TRUST_ARENA_BENCHMARK_ROWS } from '../../lib/ai-panels';

interface TrustArenaSummaryProps {
  detail: ProcurementDetailResponse;
  source: 'api' | 'mock';
}

export default function TrustArenaSummary({ detail, source }: TrustArenaSummaryProps) {
  const allowCount = detail.decision_log.filter((d) => d.decision === 'ALLOW').length;
  const denyCount = detail.decision_log.filter((d) => d.decision === 'DENY').length;
  const approvalCount = detail.decision_log.filter((d) => d.decision === 'APPROVAL_REQUIRED').length;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            TrustArena Security Evaluation &amp; Gateway Telemetry
          </h2>
          <p className="text-xs text-slate-500">
            Live procurement gateway decisions alongside reproducible 25-scenario synthetic benchmark metrics (trustarena-v1.0.0).
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
          {source === 'api' ? 'Live Decisions + Synthetic Benchmark' : 'Mock Decisions + Synthetic Benchmark'}
        </span>
      </div>

      {/* Live Procurement Decision Counts */}
      <div className="grid grid-cols-3 gap-3">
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

      {/* Synthetic Benchmark Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <caption className="bg-slate-50 px-4 py-2 text-left font-medium text-slate-600">
            Synthetic 25-scenario TrustArena benchmark (deterministic suite — isolated from live gateway state)
          </caption>
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-semibold">Security Metric</th>
              <th scope="col" className="px-4 py-2 text-left font-semibold">SEYVIXA Gateway + IntentGuard</th>
              <th scope="col" className="px-4 py-2 text-left font-semibold">Synthetic No-Gateway Baseline</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {TRUST_ARENA_BENCHMARK_ROWS.map((row) => (
              <tr key={row.metric}>
                <td className="px-4 py-2 font-medium text-slate-800">{row.metric}</td>
                <td className="px-4 py-2 font-semibold text-emerald-700">{row.measured}</td>
                <td className="px-4 py-2 text-slate-500">{row.baseline}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
