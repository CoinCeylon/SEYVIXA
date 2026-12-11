'use client';

import React from 'react';
import Link from 'next/link';
import defaultEvents from '../../mocks/decisions.json';
import defaultAgents from '../../mocks/agents.json';
import { shouldShowMockBadge } from '../../lib/ai-panels';

export interface PolicyEventItem {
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
  credential_hash?: string | null;
}

interface AgentFeedProps {
  events?: PolicyEventItem[];
  agents?: AgentItem[];
  isMockSource?: boolean;
}

export function formatActionLabel(action: string): string {
  switch (action) {
    case 'SUPPLIER_SEARCH':
      return 'Supplier Search';
    case 'QUOTE_READ':
      return 'Read Supplier Quotes';
    case 'FILE_READ':
      return 'File Read Request';
    case 'PROPOSE_PURCHASE':
      return 'Prepare Purchase Proposal';
    default:
      return action.replace(/_/g, ' ');
  }
}

export function formatTime(isoString: string): string {
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;
    return (
      date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone: 'UTC',
      }) + ' UTC'
    );
  } catch {
    return isoString;
  }
}

export default function AgentFeed({
  events: eventsProp,
  agents: agentsProp,
  isMockSource = false,
}: AgentFeedProps) {
  const events = eventsProp ?? (defaultEvents as PolicyEventItem[]);
  const agents = agentsProp ?? (defaultAgents as AgentItem[]);
  // Falling back to the bundled mocks must never look like live data.
  const showMockBadge = shouldShowMockBadge({
    isMockSource,
    eventsProvided: eventsProp !== undefined,
    agentsProvided: agentsProp !== undefined,
  });
  const agentMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) {
      map.set(a.id, a.name);
    }
    return map;
  }, [agents]);

  // Sort newest first as required by T9.5c
  const sortedEvents = React.useMemo(() => {
    if (!events || events.length === 0) return [];
    return [...events].sort((a, b) => {
      const timeA = new Date(a.created_at).getTime();
      const timeB = new Date(b.created_at).getTime();
      return timeB - timeA;
    });
  }, [events]);

  return (
    <article className="flex h-full flex-col justify-between gap-5 rounded-lg border border-border bg-white p-6">
      <div className="flex flex-col gap-5">
        {/* Stitch Card Header */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Agent activity ({sortedEvents.length} {sortedEvents.length === 1 ? 'event' : 'events'})
            </h2>
            {showMockBadge && (
              <span className="rounded-full border border-border bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                Mock data
              </span>
            )}
          </div>
          <Link
            href="/trust"
            className="text-[13px] font-medium text-primary transition-colors hover:text-accent"
          >
            View gateway log
          </Link>
        </header>

        {!sortedEvents || sortedEvents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-slate-50 p-6 text-center">
            <h3 className="text-sm font-semibold text-slate-900">No agent activity yet</h3>
            <p className="mt-1 text-xs text-slate-500">
              Autonomous agent tool calls, search attempts, and proposals will appear in this timeline.
            </p>
          </div>
        ) : (
          /* Vertical Timeline Feed matching Stitch procurement_workspace */
          <ol className="relative ml-1 flex flex-col gap-5 border-l border-border pl-5">
            {sortedEvents.map((evt) => {
              const agentName = evt.agent_id ? agentMap.get(evt.agent_id) || 'Unknown Agent' : 'System Agent';
              const isDenied = evt.decision === 'DENY';
              const isApprovalRequired = evt.decision === 'APPROVAL_REQUIRED';

              const dotColor = isDenied
                ? 'bg-bad'
                : isApprovalRequired
                ? 'bg-warn'
                : 'bg-ok';

              const badgeStyle = isDenied
                ? 'bg-bad/10 text-bad'
                : isApprovalRequired
                ? 'bg-warn/10 text-warn'
                : 'bg-ok/10 text-ok';

              return (
                <li key={evt.id} className="relative flex flex-col gap-1.5">
                  <span
                    className={`absolute -left-[25px] top-1.5 h-2 w-2 rounded-full ring-4 ring-white ${dotColor}`}
                    aria-hidden="true"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {agentName}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                        isDenied ? 'text-bad' : isApprovalRequired ? 'text-warn' : 'text-slate-700'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
                      <span>{evt.decision}</span>
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[13px] text-slate-900">
                      {formatActionLabel(evt.action)}
                      {evt.resource && (
                        <code className="ml-1.5 rounded border border-border bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                          {evt.resource}
                        </code>
                      )}
                    </p>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                      {formatTime(evt.created_at)}
                    </span>
                  </div>

                  {/* Denied Action Callout — Blueprint §4.3 Connection Rule */}
                  {isDenied && (
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded border border-bad/25 bg-bad/[0.06] px-3 py-2 text-xs text-slate-900">
                      <span>
                        <span className="font-semibold text-bad">Blocked:</span>{' '}
                        <code className="font-mono text-[11px]">{evt.reason_code}</code>
                      </span>
                      <Link
                        href={`/trust#event-${evt.id}`}
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-bad hover:underline"
                        title="Inspect policy denial on Screen 2 (Trust & Approval Centre)"
                      >
                        <span>Inspect in log</span>
                        <span aria-hidden="true">→</span>
                      </Link>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer className="border-t border-border pt-3 text-[11px] text-slate-500 flex items-center justify-between gap-2">
        <span>Denied actions link to the Trust &amp; Approval Centre audit log.</span>
        <span className="font-mono text-slate-400">Newest first</span>
      </footer>
    </article>
  );
}
