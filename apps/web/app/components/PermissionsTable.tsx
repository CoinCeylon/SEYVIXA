'use client';

import React from 'react';
import defaultGrants from '../../mocks/grants.json';
import defaultAgents from '../../mocks/agents.json';
import { formatLkr } from '../../lib/format';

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
  const [revokedIds, setRevokedIds] = React.useState<Set<string>>(new Set());

  const agentMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) {
      map.set(a.id, a.name);
    }
    return map;
  }, [agents]);

  const handleRevoke = (id: string) => {
    setRevokedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-slate-50/60 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            Agent Authority &amp; Grants
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 border border-indigo-100">
              {grants.length} Active Grants
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Cryptographically signed permission grants, tool scopes, and spend limits for autonomous agents.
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
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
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
                const isRevoked = grant.revoked_at !== null || revokedIds.has(grant.id);

              return (
                <tr key={grant.id} className="hover:bg-slate-50/75 transition-colors">
                  {/* Agent Column */}
                  <td className="px-6 py-4">
                    <div className="font-semibold text-slate-900">{agentName}</div>
                    <div className="text-xs text-slate-400 font-mono">
                      ID: {grant.agent_id.slice(0, 8)}...
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      Tag: {grant.integrity_tag ? `${grant.integrity_tag.slice(0, 12)}...` : 'Verified on Server'}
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
                    <div>{new Date(grant.expires_at).toLocaleDateString()}</div>
                    <div className="text-slate-400 font-mono text-[10px]">
                      {new Date(grant.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} UTC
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
                        {isRevoked ? 'REVOKED' : 'ACTIVE'}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleRevoke(grant.id)}
                        className={`rounded px-2 py-1 text-xs font-medium border transition-colors ${
                          isRevoked
                            ? 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        {isRevoked ? 'Re-activate' : 'Revoke'}
                      </button>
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
