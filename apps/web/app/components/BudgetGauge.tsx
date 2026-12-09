'use client';

import React from 'react';
import defaultBudget from '../../mocks/budget.json';
import defaultAgents from '../../mocks/agents.json';
import { formatLkr } from '../../lib/format';

export interface ReservationItem {
  id: string;
  procurement_id: string;
  agent_id: string;
  amount: string;
  status: 'RESERVED' | 'COMMITTED' | 'RELEASED';
  idempotency_key: string;
}

export interface BudgetSummary {
  procurement_id: string;
  total_budget_lkr: string;
  reserved_lkr: string;
  committed_lkr: string;
  remaining_lkr: string;
  reservations: ReservationItem[];
}

export interface AgentItem {
  id: string;
  name: string;
  status: string;
}

export type BudgetProp = BudgetSummary | { stub: true; message: string };

interface BudgetGaugeProps {
  budget?: BudgetProp;
  agents?: AgentItem[];
}

export default function BudgetGauge({
  budget = defaultBudget as BudgetSummary,
  agents = defaultAgents as AgentItem[],
}: BudgetGaugeProps) {
  const agentMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) {
      map.set(a.id, a.name);
    }
    return map;
  }, [agents]);

  const isStub = Boolean('stub' in budget && budget.stub);
  const total = isStub ? 120000 : (parseFloat((budget as BudgetSummary).total_budget_lkr) || 120000);
  const reserved = isStub ? 0 : (parseFloat((budget as BudgetSummary).reserved_lkr) || 0);
  const committed = isStub ? 0 : (parseFloat((budget as BudgetSummary).committed_lkr) || 0);
  const remaining = isStub ? 120000 : (parseFloat((budget as BudgetSummary).remaining_lkr) || 0);
  const reservations = isStub ? [] : ((budget as BudgetSummary).reservations || []);

  const reservedPct = Math.min(100, Math.round((reserved / total) * 100));
  const committedPct = Math.min(100, Math.round((committed / total) * 100));
  const remainingPct = Math.max(0, 100 - reservedPct - committedPct);

  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            Budget Guard &amp; Reservations
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-100">
              Row Locks Active
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
              Internal Ledger
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Real-time financial authority tracking, concurrency row locks, and idempotent reservations.
          </p>
        </div>

        {/* Currency boundary disclaimer */}
        <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 text-xs text-amber-800 border border-amber-200 font-medium">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          <span>Simulated LKR budget — not real money</span>
        </div>
      </div>

      <div className="p-6">
        {isStub && (
          <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900 flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
            <span>
              <strong>Budget Guard Stub (T4.3):</strong> {(budget as { stub: true; message: string }).message}
            </span>
          </div>
        )}

        {/* Metric Cards (2x2 grid so LKR amounts never overlap in the 5-column card) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50 p-3.5">
            <span className="block text-xs font-medium text-slate-500">Total Budget</span>
            <div className="mt-1 break-words font-mono text-base font-bold tabular-nums text-slate-900">{formatLkr(total)}</div>
            <span className="text-[11px] text-slate-400">Authorized spend</span>
          </div>

          <div className="min-w-0 rounded-lg border border-amber-200/80 bg-amber-50/60 p-3.5">
            <span className="block text-xs font-medium text-amber-800">Reserved (Pending)</span>
            <div className="mt-1 break-words font-mono text-base font-bold tabular-nums text-amber-900">{formatLkr(reserved)}</div>
            <span className="text-[11px] text-amber-700">{reservedPct}% locked by agent</span>
          </div>

          <div className="min-w-0 rounded-lg border border-indigo-200/80 bg-indigo-50/60 p-3.5">
            <span className="block text-xs font-medium text-indigo-800">Committed (Settled)</span>
            <div className="mt-1 break-words font-mono text-base font-bold tabular-nums text-indigo-900">{formatLkr(committed)}</div>
            <span className="text-[11px] text-indigo-700">{committedPct}% confirmed</span>
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-200/80 bg-emerald-50/60 p-3.5">
            <span className="block text-xs font-medium text-emerald-800">Remaining Available</span>
            <div className="mt-1 break-words font-mono text-base font-bold tabular-nums text-emerald-900">{formatLkr(remaining)}</div>
            <span className="text-[11px] text-emerald-700">{remainingPct}% unreserved</span>
          </div>
        </div>

        {/* Visual Progress Gauge */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600 mb-2">
            <span>Budget Allocation Breakdown</span>
            <span>{reservedPct}% Reserved • {remainingPct}% Free</span>
          </div>
          <div className="h-4 w-full rounded-full bg-slate-100 overflow-hidden flex border border-slate-200">
            {committedPct > 0 && (
              <div
                style={{ width: `${committedPct}%` }}
                className="bg-indigo-600 h-full transition-all"
                title={`Committed: ${committedPct}%`}
              />
            )}
            {reservedPct > 0 && (
              <div
                style={{ width: `${reservedPct}%` }}
                className="bg-amber-500 h-full transition-all"
                title={`Reserved: ${reservedPct}%`}
              />
            )}
            <div
              style={{ width: `${remainingPct}%` }}
              className="bg-emerald-500/80 h-full transition-all"
              title={`Remaining: ${remainingPct}%`}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-start gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Reserved (Agent)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Remaining Available
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-indigo-600" /> Committed
            </span>
          </div>
        </div>

        {/* Reservations Sub-Table */}
        <div className="mt-6">
          <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
            Active Reservations
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 font-normal">
              {reservations.length}
            </span>
          </h3>

          {reservations.length === 0 ? (
            <p className="text-xs text-slate-500 italic">No active budget reservations.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-white font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500">
                  <tr>
                    <th scope="col" className="px-3 py-2.5">ID</th>
                    <th scope="col" className="px-3 py-2.5">Agent</th>
                    <th scope="col" className="px-3 py-2.5">Amount (LKR)</th>
                    <th scope="col" className="px-3 py-2.5">Status</th>
                    <th scope="col" className="px-3 py-2.5">Key</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {reservations.map((res) => {
                    const agentName = agentMap.get(res.agent_id) || 'Finance Agent';
                    return (
                      <tr key={res.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-600">
                          {res.id.slice(0, 8)}…
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-900">
                          {agentName}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono font-bold tabular-nums text-slate-900">
                          {formatLkr(res.amount)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 border border-amber-200">
                            {res.status}
                          </span>
                        </td>
                        <td className="max-w-[120px] truncate px-3 py-2.5 font-mono text-[11px] text-slate-400" title={res.idempotency_key}>
                          {res.idempotency_key}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Footer Info */}
      <div className="border-t border-slate-100 bg-slate-50/50 px-6 py-3 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>
          Enforced by BudgetGuard using Postgres transactions with <code>SELECT ... FOR UPDATE</code> row locks.
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          Blueprint §4.3 &amp; Decision D53
        </span>
      </div>
    </div>
  );
}
