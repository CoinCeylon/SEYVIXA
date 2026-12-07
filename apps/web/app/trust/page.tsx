'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import GatewayNotice from '../components/GatewayNotice';
import { TrustData } from '../components/PermissionsTable';
import TrustArenaSummary from '../components/TrustArenaSummary';
import ApprovalPanel from '../components/ApprovalPanel';
import ActionTwinPanel from '../components/ActionTwinPanel';
import QuoteShieldPanel from '../components/QuoteShieldPanel';
import {
  fetchProcurementWithFallback,
  procurementAgents,
  procurementSourceLabel,
  type ProcurementDetailResponse,
} from '../../lib/api';

const DEFAULT_PROCUREMENT_ID = '40000000-0000-4000-8000-000000000001';

export default function TrustPage() {
  const [activeProcurementId, setActiveProcurementId] = useState<string>('');
  const [procurementDetail, setProcurementDetail] = useState<ProcurementDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'mock' | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');
  const [evaluatedActionId, setEvaluatedActionId] = useState<string>('');

  const loadTrustData = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchProcurementWithFallback(id);
      setProcurementDetail(res.data);
      setDataSource(res.source);
      setSelectedQuoteId((prev) => {
        if (prev && res.data.quotes.some((q) => q.id === prev)) return prev;
        return res.data.action_twin?.context.quote_id ?? res.data.quotes[0]?.id ?? '';
      });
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
    const selected = new URLSearchParams(window.location.search).get('procurement_id') || window.sessionStorage.getItem('seyvixa-procurement-id') || DEFAULT_PROCUREMENT_ID;
    setActiveProcurementId(selected);
  }, []);

  useEffect(() => {
    if (activeProcurementId) loadTrustData(activeProcurementId);
  }, [activeProcurementId, loadTrustData]);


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
              Step 2: approve the purchase with your wallet signature. Below it you can see what the agents are allowed to do and what they did.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {dataSource === 'api' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 shadow-sm">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Live data from the gateway
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 shadow-sm">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Sample data (gateway not connected)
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
        {error && <GatewayNotice message={error} onRetry={() => loadTrustData(activeProcurementId)} />}

        {/* Loading State Skeleton (T9.10) */}
        {isLoading && !procurementDetail ? (
          <div aria-label="Loading trust centre data" className="space-y-8 animate-pulse" aria-busy="true">
            <p className="text-sm font-medium text-slate-700">Loading from the gateway. This gives up after 8 seconds.</p>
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
            {/* ActionTwin AI Pre-Execution Digital Twin (read-only preview before approval) */}
            <ActionTwinPanel
              procurementId={procurementDetail?.procurement.id ?? activeProcurementId}
              detail={procurementDetail}
              selectedQuoteId={selectedQuoteId}
              onSelectQuoteId={setSelectedQuoteId}
              isMockSource={dataSource !== 'api'}
              evaluatedActionId={evaluatedActionId || undefined}
            />

            {/* QuoteShield AI — Always-visible dedicated quotation authenticity & fraud panel */}
            <QuoteShieldPanel
              authenticity={procurementDetail?.quote_authenticity}
              quotesCount={procurementDetail?.quotes.length ?? 0}
              selectedQuoteId={selectedQuoteId}
              source={dataSource === 'api' ? 'api' : 'mock'}
              mode="selected"
            />

            {/* Approval second: owner authorises exact stored action after reviewing ActionTwin & QuoteShield */}
            <section aria-label="Purchase Approval">
              <ApprovalPanel
                procurementId={procurementDetail?.procurement.id ?? activeProcurementId}
                quotes={procurementDetail?.quotes}
                selectedQuoteBinding={
                  procurementDetail?.quote_authenticity?.find((q) => q.quote_id === selectedQuoteId) ?? null
                }
                quoteId={selectedQuoteId}
                onSelectQuoteId={setSelectedQuoteId}
                onEvaluatedActionId={setEvaluatedActionId}
                isMockSource={dataSource !== 'api'}
                isLoading={isLoading}
              />
            </section>

            {procurementDetail && (
              <>
                <TrustData detail={procurementDetail} source={dataSource === 'api' ? 'api' : 'mock'} />
                <details open className="rounded-xl border border-slate-200 bg-white shadow-sm">
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between px-6 py-3 text-sm font-semibold text-slate-900">
                    <span>TrustArena — Adversarial AI Security Benchmarks</span>
                    <span className="text-xs font-normal text-slate-600">Core 25 · SourceX 15 · ActionTwin · QuoteShield</span>
                  </summary>
                  <div className="border-t border-slate-200 p-4"><TrustArenaSummary detail={procurementDetail} source={dataSource === 'api' ? 'api' : 'mock'} /></div>
                </details>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
