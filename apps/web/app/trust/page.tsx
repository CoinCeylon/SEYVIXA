'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import { describeGatewayError } from '../../lib/gateway-status';
import { resolveSection, type TrustSection } from '../../lib/journey';
import { TrustData } from '../components/PermissionsTable';
import TrustArenaSummary from '../components/TrustArenaSummary';
import ApprovalPanel from '../components/ApprovalPanel';
import PlainLanguageApprovalSummary from '../components/PlainLanguageApprovalSummary';
import ActionTwinPanel from '../components/ActionTwinPanel';
import QuoteShieldPanel from '../components/QuoteShieldPanel';
import {
  fetchProcurementWithFallback,
  type ProcurementDetailResponse,
} from '../../lib/api';

const DEFAULT_PROCUREMENT_ID = '40000000-0000-4000-8000-000000000001';

function TrustPageInner() {
  const searchParams = useSearchParams();
  const rawSection = searchParams.get('section');
  const [hashForcedGovernance, setHashForcedGovernance] = useState(false);

  useEffect(() => {
    if (!rawSection && typeof window !== 'undefined' && window.location.hash.startsWith('#event-')) {
      setHashForcedGovernance(true);
    } else {
      setHashForcedGovernance(false);
    }
  }, [rawSection]);

  const sectionMeta = resolveSection('/trust', rawSection ?? (hashForcedGovernance ? 'governance' : null));
  const activeSection = (sectionMeta?.id ?? 'approval') as TrustSection;

  const [activeProcurementId, setActiveProcurementId] = useState<string>('');
  const [procurementDetail, setProcurementDetail] = useState<ProcurementDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const signedOut = error !== null && describeGatewayError(error).problem === 'signed-out';
  const [dataSource, setDataSource] = useState<'api' | 'mock' | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');
  const [evaluatedActionId, setEvaluatedActionId] = useState<string>('');

  const loadTrustData = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchProcurementWithFallback(id);
      if (res.source === 'mock' && res.error && /\b404\b/.test(res.error) && id !== DEFAULT_PROCUREMENT_ID) {
        window.sessionStorage.removeItem('seyvixa-procurement-id');
        setActiveProcurementId(DEFAULT_PROCUREMENT_ID);
        return;
      }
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
    const selected =
      new URLSearchParams(window.location.search).get('procurement_id') ||
      window.sessionStorage.getItem('seyvixa-procurement-id') ||
      DEFAULT_PROCUREMENT_ID;
    setActiveProcurementId(selected);
  }, []);

  useEffect(() => {
    if (activeProcurementId) loadTrustData(activeProcurementId);
  }, [activeProcurementId, loadTrustData]);

  const handleExportLog = () => {
    if (!procurementDetail) return;
    const blob = new Blob([JSON.stringify(procurementDetail.decision_log, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `seyvixa-decision-log-${procurementDetail.procurement.id.slice(0, 8)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="p-6">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
        {/* Stitch Page Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold leading-8 tracking-[-0.02em] text-slate-900">
              {sectionMeta?.label ?? 'Trust & Approval Centre'}
            </h1>
            <p className="text-sm text-slate-500">
              {sectionMeta?.description ?? 'See what each agent may do, what the gateway decided, and approve the exact purchase.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {dataSource === 'api' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-ok/10 px-3 py-1 font-mono text-[11px] font-medium text-ok">
                <span className="h-1.5 w-1.5 rounded-full bg-ok animate-pulse" />
                Live gateway
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-warn/10 px-3 py-1 font-mono text-[11px] font-medium text-warn">
                <span className="h-1.5 w-1.5 rounded-full bg-warn" />
                Sample data
              </span>
            )}

            <button
              type="button"
              onClick={() => loadTrustData(activeProcurementId)}
              disabled={isLoading}
              title="Refresh trust data"
              className="inline-flex min-h-9 items-center rounded border border-border bg-white px-3 text-[13px] font-medium text-slate-900 transition-colors hover:border-light-border-hover hover:bg-slate-50 disabled:opacity-50"
            >
              <svg
                className={`mr-1.5 h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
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

            <button
              type="button"
              onClick={handleExportLog}
              disabled={!procurementDetail}
              className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded border border-border bg-white px-3.5 text-[13px] font-medium text-slate-900 transition-colors hover:border-light-border-hover hover:bg-slate-50 disabled:opacity-50"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 15V3" />
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <path d="m7 10 5 5 5-5" />
              </svg>
              Export log
            </button>
          </div>
        </div>

        {/* Error / Resilient Fallback Notice Banner */}
        {error && !signedOut && <GatewayNotice message={error} onRetry={() => loadTrustData(activeProcurementId)} />}

        {/* Loading State Skeleton (T9.10) */}
        {signedOut ? (
          <SignInRequired onRetry={() => loadTrustData(activeProcurementId)} />
        ) : isLoading && !procurementDetail ? (
          <div aria-label="Loading trust centre data" className="space-y-6 animate-pulse" aria-busy="true">
            <p className="text-sm font-medium text-slate-700">
              Loading from the gateway. This gives up after 8 seconds.
            </p>
            <div className="h-56 rounded-lg border border-border bg-white p-6" />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="h-72 rounded-lg border border-border bg-white p-6 lg:col-span-7" />
              <div className="h-72 rounded-lg border border-border bg-white p-6 lg:col-span-5" />
            </div>
          </div>
        ) : (
          <>
            {activeSection === 'approval' && (
              <>
                {(() => {
                  const activeQuote =
                    procurementDetail?.quotes.find((q) => q.id === selectedQuoteId) ??
                    procurementDetail?.quotes[0];
                  const qData = (activeQuote?.quote_data ?? {}) as Record<string, unknown>;
                  const itemLabel =
                    typeof qData.item === 'string' && qData.item.trim().length > 0
                      ? `${typeof qData.quantity === 'number' ? `${qData.quantity} × ` : ''}${qData.item}`
                      : procurementDetail?.procurement.description ?? 'Active procurement order';
                  const lkrVal =
                    typeof qData.total_lkr === 'string' || typeof qData.total_lkr === 'number'
                      ? String(qData.total_lkr)
                      : String(procurementDetail?.procurement.budget ?? '0.00');
                  return (
                    <PlainLanguageApprovalSummary
                      itemSummary={itemLabel}
                      supplierName={
                        activeQuote
                          ? `Supplier ${activeQuote.supplier_id.slice(0, 8)}`
                          : 'Selected supplier'
                      }
                      simulatedLkrAmount={lkrVal}
                      escrowTestAda="10.00"
                      isSimulatedPreview={dataSource !== 'api'}
                    />
                  );
                })()}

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

                {/* Quick links to supporting trust views */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Link
                    href="/trust?section=ai-checks"
                    className="group flex items-center justify-between rounded-lg border border-border bg-white px-5 py-4 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">
                        Pre-Check &amp; Fraud AI
                      </p>
                      <p className="text-xs text-slate-500">
                        Run ActionTwin simulation &amp; inspect QuoteShield verification before signing.
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-accent-deep">Open →</span>
                  </Link>
                  <Link
                    href="/trust?section=governance"
                    className="group flex items-center justify-between rounded-lg border border-border bg-white px-5 py-4 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">
                        Permissions &amp; Budget
                      </p>
                      <p className="text-xs text-slate-500">
                        Review agent grants, LKR budget reservations, and the gateway decision log.
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-accent-deep">Open →</span>
                  </Link>
                </div>
              </>
            )}

            {activeSection === 'ai-checks' && (
              <div className="space-y-6">
                <ActionTwinPanel
                  procurementId={procurementDetail?.procurement.id ?? activeProcurementId}
                  detail={procurementDetail}
                  selectedQuoteId={selectedQuoteId}
                  onSelectQuoteId={setSelectedQuoteId}
                  isMockSource={dataSource !== 'api'}
                  evaluatedActionId={evaluatedActionId || undefined}
                />

                <QuoteShieldPanel
                  authenticity={procurementDetail?.quote_authenticity}
                  quotesCount={procurementDetail?.quotes.length ?? 0}
                  selectedQuoteId={selectedQuoteId}
                  source={dataSource === 'api' ? 'api' : 'mock'}
                  mode="selected"
                />
              </div>
            )}

            {activeSection === 'governance' && procurementDetail && (
              <TrustData detail={procurementDetail} source={dataSource === 'api' ? 'api' : 'mock'} />
            )}

            {activeSection === 'benchmarks' && procurementDetail && (
              <section aria-label="TrustArena Security Benchmarks" className="rounded-lg border border-border bg-white p-5">
                <TrustArenaSummary
                  detail={procurementDetail}
                  source={dataSource === 'api' ? 'api' : 'mock'}
                />
              </section>
            )}
          </>
        )}

        {/* Stitch Footer Line */}
        <footer className="pt-1">
          <p className="text-[13px] text-slate-500">
            Test networks only. Prototype escrow is buyer-controlled, not neutral or trustless.
          </p>
        </footer>
      </div>
    </main>
  );
}

export default function TrustPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-slate-500">Loading trust centre…</main>}>
      <TrustPageInner />
    </Suspense>
  );
}
