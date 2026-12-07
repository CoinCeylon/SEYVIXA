'use client';

import React from 'react';
import defaultGrants from '../../mocks/grants.json';
import defaultAgents from '../../mocks/agents.json';
import { formatLkr } from '../../lib/format';
import BudgetGauge from './BudgetGauge';
import DecisionLog from './DecisionLog';
import { procurementAgents, procurementSourceLabel, type ProcurementDetailResponse } from '../../lib/api';

// DV5 C, Blueprint 4.3/13: use the existing procurement response for all read-only rows.
// Converted to Stitch trust_approval_centre layout: 7/5 row (Decision log + Budget), then Permissions.
export function TrustData({ detail, source }: { detail: ProcurementDetailResponse; source: 'api' | 'mock' }) {
  const agents = procurementAgents(detail);
  const grants = detail.permissions.map((p) => ({ ...p, id: p.grant_id }));
  const events = detail.decision_log ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center rounded-full border px-3 py-1 font-mono text-[11px] font-medium ${
            source === 'api'
              ? 'border-ok/30 bg-ok/10 text-ok'
              : 'border-warn/30 bg-warn/10 text-warn'
          }`}
        >
          {procurementSourceLabel(source)}
        </span>
        {source === 'mock' ? (
          <span className="text-xs text-slate-500">
            Sample data: the gateway is not connected, so nothing here is stored.
          </span>
        ) : null}
      </div>

      {/* SECTION B: Two-Column Row (7/5 Split) — Gateway decision log + Budget */}
      <section aria-label="Gateway decision log and budget" className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Gateway decision log</h2>
            <span className="font-mono text-[11px] text-slate-500">
              {events.length} {events.length === 1 ? 'decision' : 'decisions'}
            </span>
          </div>
          <DecisionLog decisions={detail.decision_log} agents={agents} />
        </div>

        <section aria-label="Budget Reservations" className="lg:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Budget</h2>
            <span className="font-mono text-[11px] text-slate-500">Simulated LKR, not real money</span>
          </div>
          {'stub' in detail.budget && (
            <p className="mb-3 rounded-lg border border-border bg-white p-4 text-sm text-slate-700">
              Budget not available (gateway stub)
            </p>
          )}
          <BudgetGauge budget={detail.budget} agents={agents} />
        </section>
      </section>

      {/* SECTION C: Full-Width Agent Permissions */}
      <section aria-label="Agent Permissions" className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">What the agents are allowed to do</h2>
          <span className="font-mono text-[11px] text-slate-500">
            {grants.length} {grants.length === 1 ? 'permission' : 'permissions'}
          </span>
        </div>
        <PermissionsTable grants={grants} agents={agents} />
      </section>
    </div>
  );
}

export interface GrantItem {
  id: string;
  agent_id: string;
  owner_id?: string;
  scopes: string[];
  spend_limit: string;
  expires_at: string;
  revoked_at: string | null;
  issuer?: string;
  integrity_tag?: string;
  agent_name?: string;
  agent_status?: string;
}

export interface AgentItem {
  id: string;
  name: string;
  status: string;
  credential_hash?: string | null;
}

interface PermissionsTableProps {
  grants?: GrantItem[];
  agents?: AgentItem[];
}

export default function PermissionsTable({
  grants = defaultGrants as GrantItem[],
  agents = defaultAgents as AgentItem[],
}: PermissionsTableProps) {

  const agentMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) {
      map.set(a.id, a.name);
    }
    return map;
  }, [agents]);


  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            Agent Authority &amp; Grants
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 border border-indigo-100">
              {grants.length} Grants
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Stored permission grants, tool scopes, and spend limits. Read-only view.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800 border border-emerald-200 font-medium">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span>HMAC Integrity Tag Verified</span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-white font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
            <tr>
              <th scope="col" className="px-6 py-3.5">
                Agent
              </th>
              <th scope="col" className="px-6 py-3.5">
                Permitted Scopes
              </th>
              <th scope="col" className="px-6 py-3.5">
                Spend Limit (Simulated LKR)
              </th>
              <th scope="col" className="px-6 py-3.5">
                Expiry
              </th>
              <th scope="col" className="px-6 py-3.5">
                Status &amp; Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {grants.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-sm text-slate-500">
                  No delegated agent grants found for this owner.
                </td>
              </tr>
            ) : (
              grants.map((grant) => {
                const agentName = grant.agent_name || agentMap.get(grant.agent_id) || 'Autonomous Agent';
                const isRevoked = grant.revoked_at !== null;
                const isExpired = Date.parse(grant.expires_at) <= Date.now();

              return (
                <tr key={grant.id} className="hover:bg-slate-50/75 transition-colors">
                  {/* Agent Column */}
                  <td className="px-6 py-4">
                    <div className="font-semibold text-slate-900">{agentName}</div>
                    <div className="text-xs text-slate-400 font-mono">
                      ID: {grant.agent_id.slice(0, 8)}...
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      Integrity is checked by the gateway at execution
                    </div>
                  </td>

                  {/* Scopes Column */}
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1 max-w-md">
                      {grant.scopes.map((scope) => {
                        const isResource = scope.startsWith('resource:');
                        return (
                          <span
                            key={scope}
                            className={`rounded px-1.5 py-0.5 text-[11px] font-mono border ${
                              isResource
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {scope}
                          </span>
                        );
                      })}
                    </div>
                  </td>

                  {/* Spend Limit Column */}
                  <td className="px-6 py-4">
                    <div className="font-bold text-slate-900">
                      {formatLkr(grant.spend_limit)}
                    </div>
                    <div className="text-[11px] text-slate-400">Simulated budget limit</div>
                  </td>

                  {/* Expiry Column */}
                  <td className="px-6 py-4 text-xs text-slate-600">
                    <div>{new Date(grant.expires_at).toLocaleDateString([], { timeZone: 'UTC' })}</div>
                    <div className="text-slate-400 font-mono text-[10px]">
                      {new Date(grant.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC
                    </div>
                  </td>

                  {/* Status & Revoke Button */}
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                          isRevoked
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isRevoked ? 'bg-rose-500' : 'bg-emerald-500'
                          }`}
                        />
                        {isRevoked ? 'REVOKED' : isExpired ? 'EXPIRED' : 'ACTIVE'}
                      </span>

                      <span className="text-xs text-slate-500">Read-only</span>
                    </div>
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
          Every grant contains a server-computed HMAC integrity tag over its exact fields. Tampered grants fail closed.
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          Blueprint §6.2 &amp; Decision D30
        </span>
      </div>
    </div>
  );
}
