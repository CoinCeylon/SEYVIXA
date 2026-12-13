'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import { describeGatewayError } from '../../lib/gateway-status';
import { resolveSection, type WorkspaceSection } from '../../lib/journey';
import RequestForm from '../components/RequestForm';
import IntentGuardPanel from '../components/IntentGuardPanel';
import SourceXPanel from '../components/SourceXPanel';
import WorkflowPanel from '../components/WorkflowPanel';
import DemoModeGuide from '../components/DemoModeGuide';
import ProcurementSelector from '../components/ui/ProcurementSelector';
import { WorkspaceData } from '../components/QuoteTable';
import {
  fetchProcurementWithFallback,
  type ProcurementDetailResponse,
  type Procurement,
} from '../../lib/api';

const DEFAULT_PROCUREMENT_ID = '40000000-0000-4000-8000-000000000001';

function WorkspacePageInner() {
  const searchParams = useSearchParams();
  const sectionMeta = resolveSection('/workspace', searchParams.get('section'));
  const activeSection = (sectionMeta?.id ?? 'overview') as WorkspaceSection;

  const [activeProcurementId, setActiveProcurementId] = useState<string>('');
  const [procurementDetail, setProcurementDetail] = useState<ProcurementDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const signedOut = error !== null && describeGatewayError(error).problem === 'signed-out';
  const [dataSource, setDataSource] = useState<'api' | 'mock' | null>(null);
  const [showRequestForm, setShowRequestForm] = useState<boolean>(false);

  const loadProcurement = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchProcurementWithFallback(id);
      if (res.source === 'mock' && res.error && /\b404\b/.test(res.error) && id !== DEFAULT_PROCUREMENT_ID) {
        window.sessionStorage.removeItem('seyvixa-procurement-id');
        setActiveProcurementId(DEFAULT_PROCUREMENT_ID);
        return;
      }
      if (res.source !== 'api') {
        // Never render hardcoded mock fixtures in the live UI — only real database data.
        setProcurementDetail(null);
        setDataSource(null);
        setError(res.error ?? 'Could not reach the database gateway.');
        return;
      }
      setProcurementDetail(res.data);
      setDataSource('api');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`Failed to load procurement: ${msg}`);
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
    if (activeProcurementId) loadProcurement(activeProcurementId);
  }, [activeProcurementId, loadProcurement]);

  useEffect(() => {
    if (!showRequestForm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRequestForm(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showRequestForm]);

  const handleProcurementCreated = (newProc: Procurement, isLive: boolean) => {
    if (isLive) {
      window.sessionStorage.setItem('seyvixa-procurement-id', newProc.id);
    }
    setActiveProcurementId(newProc.id);
    setShowRequestForm(false);
    if (!isLive && procurementDetail) {
      setProcurementDetail({
        ...procurementDetail,
        procurement: newProc,
      });
      setDataSource('mock');
    } else {
      loadProcurement(newProc.id);
    }
  };

  const handleResetToDemoProcurement = () => {
    window.sessionStorage.removeItem('seyvixa-procurement-id');
    setActiveProcurementId(DEFAULT_PROCUREMENT_ID);
  };

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
        {/* a) Stitch Header Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold leading-8 tracking-[-0.02em] text-slate-900">
              {sectionMeta?.label === 'Overview'
                ? 'Procurement Workspace'
                : sectionMeta?.label ?? 'Procurement Workspace'}
            </h1>
            <p className="text-sm text-slate-500">
              {sectionMeta?.description ?? 'Create requests, compare suppliers and watch what your agents do.'}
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

            {activeProcurementId && activeProcurementId !== DEFAULT_PROCUREMENT_ID && (
              <button
                type="button"
                onClick={handleResetToDemoProcurement}
                className="inline-flex min-h-9 items-center rounded border border-border bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:border-light-border-hover hover:bg-slate-50"
              >
                Demo request
              </button>
            )}

            <button
              type="button"
              onClick={() => loadProcurement(activeProcurementId)}
              disabled={isLoading}
              title="Refresh procurement data"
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
              onClick={() => setShowRequestForm(true)}
              disabled={signedOut}
              aria-haspopup="dialog"
              aria-expanded={showRequestForm}
              className="inline-flex min-h-9 shrink-0 items-center justify-center rounded bg-accent px-4 text-[13px] font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              New procurement request
            </button>
          </div>
        </div>

        <ProcurementSelector
          procurementId={activeProcurementId}
          onSelect={(id) => {
            const nextId = id || DEFAULT_PROCUREMENT_ID;
            window.sessionStorage.setItem('seyvixa-procurement-id', nextId);
            setActiveProcurementId(nextId);
          }}
          onClear={handleResetToDemoProcurement}
          onRefresh={() => loadProcurement(activeProcurementId)}
          loading={isLoading}
        />

        <DemoModeGuide />

        {/* Error / Resilient Fallback Notice Banner */}
        {error && !signedOut && <GatewayNotice message={error} onRetry={() => loadProcurement(activeProcurementId)} />}

        {/* Modal Overlay for Procurement Request Form (T9.5a, T9.9) */}
        {showRequestForm && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="New procurement request"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowRequestForm(false);
            }}
          >
            <div className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white shadow-xl">
              <button
                type="button"
                onClick={() => setShowRequestForm(false)}
                aria-label="Close modal"
                className="absolute right-4 top-4 z-10 inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-white text-slate-500 transition-colors hover:border-light-border-hover hover:bg-slate-50 hover:text-slate-900"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
              <section aria-label="Procurement Request">
                <RequestForm onProcurementCreated={handleProcurementCreated} />
              </section>
            </div>
          </div>
        )}

        {/* Loading State Skeleton (T9.10) */}
        {signedOut ? (
          <SignInRequired onRetry={() => loadProcurement(activeProcurementId)} />
        ) : isLoading && !procurementDetail ? (
          <div aria-label="Loading workspace data" className="space-y-6 animate-pulse" aria-busy="true">
            <p className="text-sm font-medium text-slate-700">
              Loading from the gateway. This gives up after 8 seconds.
            </p>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-32 rounded-lg border border-border bg-white p-6" />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="h-72 rounded-lg border border-border bg-white p-6 lg:col-span-7" />
              <div className="h-72 rounded-lg border border-border bg-white p-6 lg:col-span-5" />
            </div>
          </div>
        ) : (
          <>
            {procurementDetail && (
              <>
                {activeSection === 'ai' ? (
                  <section aria-label="IntentGuard AI, SourceX AI, and TrustRAG" className="space-y-6 rounded-lg border border-border bg-white p-5">
                    <SourceXPanel
                      detail={procurementDetail}
                      source={dataSource === 'api' ? 'api' : 'mock'}
                      onDiscoveryComplete={() => {
                        if (dataSource === 'api') void loadProcurement(procurementDetail.procurement.id);
                      }}
                    />
                    <IntentGuardPanel
                      detail={procurementDetail}
                      source={dataSource === 'api' ? 'api' : 'mock'}
                    />
                  </section>
                ) : (
                  <>
                    {activeSection === 'overview' && (
                      <WorkflowPanel
                        procurementId={procurementDetail.procurement.id}
                        detail={procurementDetail}
                        source={dataSource === 'api' ? 'api' : 'mock'}
                        onWorkflowUpdated={() => {
                          if (dataSource === 'api') void loadProcurement(procurementDetail.procurement.id);
                        }}
                      />
                    )}
                    <WorkspaceData
                      detail={procurementDetail}
                      source={dataSource === 'api' ? 'api' : 'mock'}
                      section={activeSection}
                    />
                  </>
                )}
              </>
            )}
          </>
        )}

        {/* e) Stitch Footer Line */}
        <footer className="pt-1">
          <p className="text-[13px] text-slate-500">
            Test networks only. Prototype escrow is buyer-controlled, not neutral or trustless.
          </p>
        </footer>
      </div>
    </main>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-slate-500">Loading workspace…</main>}>
      <WorkspacePageInner />
    </Suspense>
  );
}
