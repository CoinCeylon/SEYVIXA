'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import PermissionsTable, { type GrantItem } from '../components/PermissionsTable';
import BudgetGauge, { type BudgetProp } from '../components/BudgetGauge';
import DecisionLog, { type DecisionItem } from '../components/DecisionLog';
import ApprovalPanel from '../components/ApprovalPanel';
import defaultAgents from '../../mocks/agents.json';
import {
  fetchProcurementWithFallback,
  type ProcurementDetailResponse,
} from '../../lib/api';

const DEFAULT_PROCUREMENT_ID = '40000000-0000-4000-8000-000000000001';

export default function TrustPage() {
  const [activeProcurementId, setActiveProcurementId] = useState<string>(DEFAULT_PROCUREMENT_ID);
  const [procurementDetail, setProcurementDetail] = useState<ProcurementDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'mock' | null>(null);

  const loadTrustData = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchProcurementWithFallback(id);
      setProcurementDetail(res.data);
      setDataSource(res.source);
      if (res.source === 'mock' && res.error) {
        setError(`Gateway API offline or unreachable (${res.error}). Displaying local mock fixtures.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`Failed to load trust centre data: ${msg}`);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrustData(activeProcurementId);
  }, [activeProcurementId, loadTrustData]);

  // Map permissions to GrantItem format for PermissionsTable
  const grantsList = useMemo<GrantItem[]>(() => {
    if (!procurementDetail) return [];
    return procurementDetail.permissions.map((p) => ({
      id: p.grant_id,
      agent_id: p.agent_id,
      owner_id: procurementDetail.procurement.owner_id,
      scopes: p.scopes,
      spend_limit: p.spend_limit,
      expires_at: p.expires_at,
      revoked_at: p.revoked_at,
      issuer: 'seyvixa-gateway',
      agent_name: p.agent_name,
      agent_status: p.agent_status,
    }));
  }, [procurementDetail]);

  const budgetData = procurementDetail?.budget as BudgetProp | undefined;
  const decisionsList = (procurementDetail?.decision_log ?? []) as DecisionItem[];

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header & Live Status Bar */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Trust &amp; Approval Centre
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Screen 2: Control delegated agent authority, inspect the gateway decision log, track budget reservations, and execute purchase approvals.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {dataSource === 'api' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 shadow-sm">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Live Gateway API Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 shadow-sm">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Offline Demo Mode (Mocks)
              </span>
            )}
            <button
              type="button"
              onClick={() => loadTrustData(activeProcurementId)}
              disabled={isLoading}
              title="Refresh trust data"
              className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            >
              <svg
                className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              Refresh
            </button>
          </div>
        </div>

        {/* Error / Resilient Fallback Notice Banner */}
        {error && (
          <div
            role="status"
            className="flex items-start justify-between rounded-lg border border-amber-200 bg-amber-50/90 p-4 text-sm text-amber-800 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 text-amber-500">ℹ</span>
              <div>
                <p className="font-semibold text-amber-900">Gateway Status Note</p>
                <p className="mt-0.5 text-xs text-amber-700">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => loadTrustData(activeProcurementId)}
              className="text-xs font-semibold text-amber-900 underline hover:text-amber-700"
            >
              Retry Connection
            </button>
          </div>
        )}

        {/* Loading State Skeleton (T9.10) */}
        {isLoading && !procurementDetail ? (
          <div aria-label="Loading trust centre data" className="space-y-8 animate-pulse">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="h-5 w-48 rounded bg-slate-200" />
              <div className="h-4 w-72 rounded bg-slate-100" />
              <div className="h-32 w-full rounded bg-slate-100" />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="h-5 w-48 rounded bg-slate-200" />
              <div className="h-4 w-72 rounded bg-slate-100" />
              <div className="h-32 w-full rounded bg-slate-100" />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="h-5 w-48 rounded bg-slate-200" />
              <div className="h-4 w-72 rounded bg-slate-100" />
              <div className="h-32 w-full rounded bg-slate-100" />
            </div>
          </div>
        ) : (
          <>
            {/* Screen 2 Component 1: Agent Permissions Table (T9.6, T9.9, T9.10) */}
            <section aria-label="Agent Permissions">
              <PermissionsTable grants={grantsList} agents={defaultAgents} />
            </section>

            {/* Screen 2 Component 2: Budget Gauge & Reservations (T9.6, T9.9, T9.10) */}
            <section aria-label="Budget Reservations">
              <BudgetGauge budget={budgetData} agents={defaultAgents} />
            </section>

            {/* Screen 2 Component 3: Gateway Decision Log (T9.6, T9.9, T9.10) */}
            <section aria-label="Policy Gateway Decision Log">
              <DecisionLog decisions={decisionsList} agents={defaultAgents} />
            </section>

            {/* Screen 2 Component 4: Purchase Approval Panel (T9.6, T9.9, T9.2b) */}
            <section aria-label="Purchase Approval">
              <ApprovalPanel
                quoteId={procurementDetail?.quotes[0]?.id}
                isMockSource={dataSource !== 'api'}
                isLoading={isLoading}
              />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
