'use client';

import React from 'react';
import defaultDecisions from '../../mocks/decisions.json';
import defaultAgents from '../../mocks/agents.json';

export interface DecisionItem {
  id: string;
  agent_id: string | null;
  action: string;
  decision: import('@seyvixa/shared').PolicyEvent['decision'];
  reason_code: string;
  created_at: string;
  procurement_id?: string | null;
  action_id?: string | null;
  resource?: string | null;
}

export interface AgentItem {
  id: string;
  name: string;
  status: string;
}

interface DecisionLogProps {
  decisions?: DecisionItem[];
  agents?: AgentItem[];
}

export default function DecisionLog({
  decisions = defaultDecisions as DecisionItem[],
  agents = defaultAgents as AgentItem[],
}: DecisionLogProps) {
  const [filter, setFilter] = React.useState<'ALL' | 'ALLOW' | 'DENY' | 'APPROVAL_REQUIRED'>('ALL');
  const [highlightedId, setHighlightedId] = React.useState<string | null>(null);

  const agentMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) {
      map.set(a.id, a.name);
    }
    return map;
  }, [agents]);

  // Check URL hash on mount for deep link from Screen 1 (e.g. #event-8000...0003)
  React.useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const hashId = window.location.hash.replace('#event-', '');
      if (hashId) {
        setHighlightedId(hashId);
        const el = document.getElementById(`event-${hashId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }
  }, []);

  const filteredDecisions = React.useMemo(() => {
    if (filter === 'ALL') return decisions;
    return decisions.filter((d) => d.decision === filter);
  }, [decisions, filter]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            Gateway Policy Decision Log
            <span className="text-xs font-normal text-slate-500">
              · {decisions.length} events
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Immutable log of all gateway policy checks, prompt injection denials, and tool authorizations.
          </p>
        </div>

        {/* Stitch Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter decisions">
          {(['ALL', 'ALLOW', 'DENY', 'APPROVAL_REQUIRED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-full px-2.5 py-1 font-mono text-[11px] transition-colors ${
                filter === tab
                  ? 'bg-accent-tint font-medium text-accent-deep'
                  : 'border border-border bg-slate-50 text-slate-500 hover:border-light-border-hover hover:text-slate-900'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab}
            </button>
          ))}
        </div>
      </div>

      {/* Decision Table */}
      <div className="overflow-x-auto">
        <table className="w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-white font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500">
            <tr>
              <th scope="col" className="px-3.5 py-3">Timestamp</th>
              <th scope="col" className="px-3.5 py-3">Agent</th>
              <th scope="col" className="px-3.5 py-3">Action &amp; Target</th>
              <th scope="col" className="px-3.5 py-3">Decision</th>
              <th scope="col" className="px-3.5 py-3">Reason Code</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filteredDecisions.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                  No policy events found matching current filter.
                </td>
              </tr>
            ) : (
              filteredDecisions.map((item) => {
                const agentName = item.agent_id ? agentMap.get(item.agent_id) || 'Autonomous Agent' : 'System';
                const isDenied = item.decision === 'DENY';
                const isApproval = item.decision === 'APPROVAL_REQUIRED';
                const isHighlighted = highlightedId === item.id;

              return (
                <tr
                  key={item.id}
                  id={`event-${item.id}`}
                  className={`transition-colors ${
                    isHighlighted
                      ? 'bg-amber-100/70 ring-2 ring-amber-400'
                      : isDenied
                      ? 'bg-rose-50/40 hover:bg-rose-50/70'
                      : 'hover:bg-slate-50/80'
                  }`}
                >
                  {/* Timestamp & ID */}
                  <td className="px-3.5 py-3 whitespace-nowrap">
                    <div className="font-mono text-[11px] tabular-nums text-slate-600">
                      {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} UTC
                    </div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {item.id.slice(0, 8)}…
                    </div>
                  </td>

                  {/* Agent */}
                  <td className="px-3.5 py-3 whitespace-nowrap">
                    <div className="font-semibold text-slate-900">{agentName}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {item.agent_id ? `${item.agent_id.slice(-4)}` : 'Gateway'}
                    </div>
                  </td>

                  {/* Action & Resource */}
                  <td className="px-3.5 py-3 max-w-[170px]">
                    <div className="font-mono text-[11px] font-bold text-slate-800 break-words">
                      {item.action}
                    </div>
                    {item.resource && (
                      <div className="mt-0.5">
                        <code
                          title={item.resource}
                          className="inline-block max-w-[150px] truncate rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
                        >
                          {item.resource}
                        </code>
                      </div>
                    )}
                  </td>

                  {/* Decision Badge */}
                  <td className="px-3.5 py-3 whitespace-nowrap">
                    {item.decision === 'ALLOW' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <svg className="h-3.5 w-3.5 shrink-0 text-emerald-600" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span>ALLOW</span>
                      </span>
                    )}
                    {isApproval && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                        <svg className="h-3.5 w-3.5 shrink-0 text-amber-600" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
                          <path d="M8 5V8.5M8 11H8.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                        </svg>
                        <span>APPROVAL_REQUIRED</span>
                      </span>
                    )}
                    {isDenied && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700">
                        <svg className="h-3.5 w-3.5 shrink-0 text-rose-600" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                        </svg>
                        <span>DENY</span>
                      </span>
                    )}
                  </td>

                  {/* Reason Code */}
                  <td className="px-3.5 py-3">
                    <span
                      className={`inline-block font-mono text-[11px] font-medium break-words ${
                        isDenied
                          ? 'text-rose-700 bg-rose-100/60 px-1.5 py-0.5 rounded border border-rose-200'
                          : isApproval
                          ? 'text-amber-800'
                          : 'text-slate-600'
                      }`}
                    >
                      {item.reason_code}
                    </span>
                    {isDenied && item.resource === 'payroll.csv' && (
                      <p className="mt-1 text-[11px] text-rose-600">
                        Blocked unauthorized file access attempt
                      </p>
                    )}
                  </td>
                </tr>
              );
            })
          )}
          </tbody>
        </table>
      </div>

      {/* Footer Info */}
      <div className="border-t border-slate-100 bg-slate-50/50 px-6 py-3 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>
          Target of Screen 1 deep-link: <code>#event-[id]</code> anchors allow direct navigation from agent activity feed.
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          Blueprint §4.3 Connection Rule
        </span>
      </div>
    </div>
  );
}
