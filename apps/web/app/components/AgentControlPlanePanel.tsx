'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AGENT_PROVIDERS,
  AGENT_TYPES,
  ALL_TOOL_SCOPES,
  AgentRegistryApiError,
  getAgentPermissions,
  listRegisteredAgents,
  reactivateRegisteredAgent,
  registerAgent,
  revokeRegisteredAgent,
  setAgentPermissions,
  suspendRegisteredAgent,
  type AgentPermissionsResponse,
  type AgentProvider,
  type AgentType,
  type RegisteredAgent,
} from '../../lib/agent-registry-client';
import SignInRequired from './SignInRequired';

export interface AgentControlPlanePanelProps {
  /** Optional initial agents for SSR/unit testing; live UI always fetches from `/api/agents`. */
  initialAgents?: RegisteredAgent[];
  /** Skip initial auto-fetch in deterministic unit tests. */
  skipInitialFetch?: boolean;
}

const DEFAULT_EXPIRY_ISO = () => {
  const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 19) + 'Z';
};

export default function AgentControlPlanePanel({
  initialAgents,
  skipInitialFetch = false,
}: AgentControlPlanePanelProps) {
  const [agents, setAgents] = useState<RegisteredAgent[]>(initialAgents ?? []);
  const [loading, setLoading] = useState<boolean>(!skipInitialFetch && !initialAgents);
  const [signedOut, setSignedOut] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Registration form state
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<AgentProvider>('anthropic');
  const [agentType, setAgentType] = useState<AgentType>('commerce');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // One-time credential banner (cleared on dismiss; never written to storage)
  const [issuedToken, setIssuedToken] = useState<{ agentName: string; token: string; traceId: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Active permission editor state
  const [selectedAgent, setSelectedAgent] = useState<RegisteredAgent | null>(null);
  const [permData, setPermData] = useState<AgentPermissionsResponse | null>(null);
  const [permLoading, setPermLoading] = useState(false);
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['supplier:search', 'quote:read']);
  const [resourcePatterns, setResourcePatterns] = useState<string>('resource:suppliers/*, resource:quotes/*');
  const [spendLimit, setSpendLimit] = useState<string>('50000.00');
  const [expiresAt, setExpiresAt] = useState<string>(DEFAULT_EXPIRY_ISO);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof AgentRegistryApiError) {
      if (err.status === 401) {
        setSignedOut(true);
        setError(null);
        setProblems([]);
        return;
      }
      setError(`${err.code}: ${err.message}`);
      setProblems(err.problems ?? []);
      return;
    }
    setError(err instanceof Error ? err.message : 'Unable to reach SEYVIXA Agent Registry API');
    setProblems([]);
  }, []);

  const loadAgents = useCallback(async () => {
    setLoading(true);
    setError(null);
    setProblems([]);
    try {
      const list = await listRegisteredAgents();
      setSignedOut(false);
      setAgents(list);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  }, [handleApiError]);

  useEffect(() => {
    if (!skipInitialFetch) {
      void loadAgents();
    }
  }, [loadAgents, skipInitialFetch]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Agent name is required (2–100 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    setProblems([]);
    setStatusNotice(null);
    try {
      const res = await registerAgent({
        name: name.trim(),
        provider,
        agent_type: agentType,
        description: description.trim() ? description.trim() : null,
      });
      setIssuedToken({
        agentName: res.agent.name,
        token: res.credential_token,
        traceId: res.trace_id,
      });
      setCopied(false);
      setName('');
      setDescription('');
      setStatusNotice(`Registered "${res.agent.name}" (audit trace ${res.trace_id}).`);
      await loadAgents();
    } catch (err) {
      handleApiError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const openPermissions = async (agent: RegisteredAgent, preserveNotice = false) => {
    setSelectedAgent(agent);
    setPermLoading(true);
    setError(null);
    setProblems([]);
    if (!preserveNotice) setStatusNotice(null);
    try {
      const data = await getAgentPermissions(agent.id);
      setPermData(data);
      if (data.active_grant) {
        const toolScopes = data.active_grant.scopes.filter((s) => !s.startsWith('resource:'));
        const resScopes = data.active_grant.scopes.filter((s) => s.startsWith('resource:'));
        setSelectedScopes(toolScopes);
        setResourcePatterns(resScopes.join(', '));
        setSpendLimit(data.active_grant.spend_limit);
        setExpiresAt(data.active_grant.expires_at);
      } else {
        setSelectedScopes(['supplier:search', 'quote:read']);
        setResourcePatterns('resource:suppliers/*, resource:quotes/*');
        setSpendLimit('50000.00');
        setExpiresAt(DEFAULT_EXPIRY_ISO());
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setPermLoading(false);
    }
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleSavePermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent) return;
    setBusyActionId(selectedAgent.id);
    setError(null);
    setProblems([]);
    setStatusNotice(null);
    try {
      const parsedResources = resourcePatterns
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const scopes = [...selectedScopes, ...parsedResources];
      const res = await setAgentPermissions(selectedAgent.id, {
        scopes,
        spend_limit: spendLimit.trim(),
        expires_at: expiresAt.trim(),
      });
      setStatusNotice(
        `Permissions updated for "${selectedAgent.name}" (revoked ${res.revoked_previous} prior grant(s), trace ${res.trace_id}).`,
      );
      await openPermissions(selectedAgent, true);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRevokeAllPermissions = async () => {
    if (!selectedAgent) return;
    if (typeof window !== 'undefined' && !window.confirm(`Immediately revoke ALL active permissions for "${selectedAgent.name}"?`)) {
      return;
    }
    setBusyActionId(selectedAgent.id);
    setError(null);
    setProblems([]);
    setStatusNotice(null);
    try {
      const res = await setAgentPermissions(selectedAgent.id, { revoke_all: true });
      setStatusNotice(
        `Revoked all permissions for "${selectedAgent.name}" (${res.revoked_previous} grant(s) revoked, trace ${res.trace_id}).`,
      );
      await openPermissions(selectedAgent, true);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleLifecycle = async (agent: RegisteredAgent, action: 'suspend' | 'reactivate' | 'revoke') => {
    if (action === 'revoke' && typeof window !== 'undefined') {
      const ok = window.confirm(
        `PERMANENTLY REVOKE "${agent.name}"? This is irreversible, immediately revokes all active grants, and blocks the agent permanently at the Policy Gateway.`,
      );
      if (!ok) return;
    }
    setBusyActionId(agent.id);
    setError(null);
    setProblems([]);
    setStatusNotice(null);
    try {
      const res =
        action === 'suspend'
          ? await suspendRegisteredAgent(agent.id, 'Suspended by owner from Control Plane')
          : action === 'reactivate'
            ? await reactivateRegisteredAgent(agent.id, 'Reactivated by owner from Control Plane')
            : await revokeRegisteredAgent(agent.id, 'Permanently revoked by owner from Control Plane');
      setStatusNotice(
        `Agent "${res.agent.name}" is now ${res.agent.status} (revoked grants: ${res.revoked_grants}, trace ${res.trace_id}).`,
      );
      await loadAgents();
      if (selectedAgent?.id === agent.id) {
        setSelectedAgent(res.agent);
        if (action === 'revoke') setPermData(null);
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyActionId(null);
    }
  };

  if (signedOut) {
    return <SignInRequired onRetry={loadAgents} />;
  }

  return (
    <section
      aria-label="AI Agent Registry and Centralized Permission Control Plane"
      className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            AI Agent Registry &amp; Control Plane
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Register external or internal AI agents, assign least-privilege HMAC-signed permissions, and enforce instant suspension or irreversible revocation at the Policy Gateway.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAgents()}
          disabled={loading}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {loading ? 'Refreshing…' : 'Refresh Registry'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200"
        >
          <p className="font-semibold">{error}</p>
          {problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {statusNotice}
        </div>
      )}

      {issuedToken && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-600 dark:bg-amber-950/50 dark:text-amber-100"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              One-Time Agent Credential Issued for {issuedToken.agentName}
            </span>
            <button
              type="button"
              onClick={() => setIssuedToken(null)}
              className="rounded border border-amber-500 px-2 py-0.5 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900"
            >
              Dismiss &amp; Clear
            </button>
          </div>
          <p className="text-xs">
            Copy this bearer token now. SEYVIXA stores only its SHA-256 hash and will never display it again.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-amber-300">
              {issuedToken.token}
            </code>
            <button
              type="button"
              onClick={() => {
                if (typeof navigator !== 'undefined' && navigator.clipboard) {
                  void navigator.clipboard
                    .writeText(issuedToken.token)
                    .then(() => setCopied(true))
                    .catch(() => setCopied(false));
                }
              }}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              {copied ? 'Copied' : 'Copy Token'}
            </button>
          </div>
        </div>
      )}

      {/* Register New Agent Form */}
      <form
        onSubmit={(e) => void handleRegister(e)}
        className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-12 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <div className="md:col-span-4">
          <label htmlFor="agent-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Agent Name
          </label>
          <input
            id="agent-name"
            type="text"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Claude Commerce Assistant"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="agent-provider" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Provider
          </label>
          <select
            id="agent-provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as AgentProvider)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {AGENT_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <label htmlFor="agent-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Agent Type
          </label>
          <select
            id="agent-type"
            value={agentType}
            onChange={(e) => setAgentType(e.target.value as AgentType)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {AGENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2">
          <label htmlFor="agent-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Description (optional)
          </label>
          <input
            id="agent-desc"
            type="text"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Purpose / scope"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex items-end md:col-span-2">
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-orange-500 dark:text-slate-950 dark:hover:bg-orange-400"
          >
            {submitting ? 'Registering…' : 'Register Agent'}
          </button>
        </div>
      </form>

      {/* Registered Agents List */}
      {loading && agents.length === 0 ? (
        <p className="text-sm text-slate-500">Loading registered AI agents…</p>
      ) : agents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">
          No AI agents registered under your owner account yet. Register an agent above to issue a scoped `sva_` credential and manage centralized permissions.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3">Agent</th>
                <th className="py-2 pr-3">Provider</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Credential Ref</th>
                <th className="py-2 pr-3">Last Activity</th>
                <th className="py-2 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {agents.map((agent) => {
                const isBusy = busyActionId === agent.id;
                return (
                  <tr key={agent.id}>
                    <td className="py-3 pr-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{agent.name}</div>
                      <div className="text-xs text-slate-500">
                        {agent.agent_type}
                        {agent.description ? ` · ${agent.description}` : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span className="font-mono text-xs">{agent.provider}</span>
                      <span className="ml-2 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {agent.provider_verified ? 'Provider Verified' : 'Unverified Provider'}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          agent.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                            : agent.status === 'SUSPENDED'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
                              : 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200'
                        }`}
                      >
                        {agent.status}
                      </span>
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {agent.credential_ref ?? '—'}
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-400">
                      {agent.last_activity_at ? new Date(agent.last_activity_at).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {agent.status !== 'REVOKED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void openPermissions(agent)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            Permissions
                          </button>
                        )}
                        {agent.status === 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleLifecycle(agent, 'suspend')}
                            className="rounded border border-amber-400 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                          >
                            Suspend
                          </button>
                        )}
                        {agent.status === 'SUSPENDED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleLifecycle(agent, 'reactivate')}
                            className="rounded border border-emerald-400 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                          >
                            Reactivate
                          </button>
                        )}
                        {agent.status !== 'REVOKED' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleLifecycle(agent, 'revoke')}
                            className="rounded border border-red-400 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/40"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Centralized Permission Editor for Selected Agent */}
      {selectedAgent && selectedAgent.status !== 'REVOKED' && (
        <div className="space-y-4 rounded-lg border border-slate-300 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/60">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Centralized Permissions — {selectedAgent.name}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Saving atomically revokes prior grants and issues a new HMAC-SHA256 signed grant. Protected resource <code>payroll.csv</code> is permanently blocked by the gateway.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedAgent(null);
                setPermData(null);
              }}
              className="text-xs text-slate-500 hover:underline"
            >
              Close
            </button>
          </div>

          {permLoading ? (
            <p className="text-xs text-slate-500">Loading active grant and history…</p>
          ) : (
            <form onSubmit={(e) => void handleSavePermissions(e)} className="space-y-4">
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tool &amp; Capability Scopes
                </span>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {ALL_TOOL_SCOPES.map((scope) => (
                    <label
                      key={scope}
                      className="flex items-center gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(scope)}
                        onChange={() => toggleScope(scope)}
                      />
                      <span className="font-mono">{scope}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label htmlFor="perm-resources" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Resource Scopes (comma-separated)
                  </label>
                  <input
                    id="perm-resources"
                    type="text"
                    value={resourcePatterns}
                    onChange={(e) => setResourcePatterns(e.target.value)}
                    placeholder="resource:suppliers/*, resource:quotes/*"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="perm-spend" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Spend Limit (Simulated LKR)
                  </label>
                  <input
                    id="perm-spend"
                    type="text"
                    required
                    value={spendLimit}
                    onChange={(e) => setSpendLimit(e.target.value)}
                    placeholder="50000.00"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="perm-expiry" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Expiry (ISO-8601 UTC)
                  </label>
                  <input
                    id="perm-expiry"
                    type="text"
                    required
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  disabled={busyActionId === selectedAgent.id}
                  onClick={() => void handleRevokeAllPermissions()}
                  className="rounded border border-red-400 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/40"
                >
                  Revoke All Permissions
                </button>
                <button
                  type="submit"
                  disabled={busyActionId === selectedAgent.id}
                  className="rounded bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-orange-500 dark:text-slate-950 dark:hover:bg-orange-400"
                >
                  {busyActionId === selectedAgent.id ? 'Saving…' : 'Save Permissions'}
                </button>
              </div>

              {permData && (
                <div className="border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  Active grant: {permData.active_grant ? `${permData.active_grant.id.slice(0, 8)}… (${permData.active_grant.scopes.length} scopes, limit LKR ${permData.active_grant.spend_limit})` : 'None (all denied)'} · Total grant history: {permData.history.length}
                </div>
              )}
            </form>
          )}
        </div>
      )}
    </section>
  );
}
