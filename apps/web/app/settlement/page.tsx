'use client';

import React, { useCallback, useEffect, useState } from 'react';
import GatewayNotice from '../components/GatewayNotice';
import MidnightCard from '../components/MidnightCard';
import CardanoEscrowCard, { StoredSettlementSummary } from '../components/CardanoEscrowCard';
import ReceiptCard from '../components/ReceiptCard';
import QuoteShieldPanel from '../components/QuoteShieldPanel';
import {
  fetchSettlementWithFallback,
  type SettlementData,
  type ProcurementDetailResponse,
} from '../../lib/api';

const DEFAULT_PROCUREMENT_ID = '40000000-0000-4000-8000-000000000001';

export default function SettlementPage() {
  const [activeProcurementId, setActiveProcurementId] = useState<string>('');
  const [settlementData, setSettlementData] = useState<SettlementData | null>(null);
  const [detail, setDetail] = useState<ProcurementDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dataSource, setDataSource] = useState<'api' | 'mock' | null>(null);

  const loadSettlementData = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchSettlementWithFallback(id);
      setSettlementData(res.source === 'mock' ? res.data : null);
      setDetail(res.source === 'api' ? res.data : null);
      setDataSource(res.source);
      if (res.source === 'mock' && res.error) {
        setError(`${res.error} Displaying labelled mock fixtures.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`Failed to load settlement centre data: ${msg}`);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const selected = new URLSearchParams(window.location.search).get('procurement_id') || window.sessionStorage.getItem('seyvixa-procurement-id') || DEFAULT_PROCUREMENT_ID;
    setActiveProcurementId(selected);
  }, []);

  useEffect(() => {
    if (activeProcurementId) loadSettlementData(activeProcurementId);
  }, [activeProcurementId, loadSettlementData]);

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header & Live Status Bar */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Settlement &amp; Proof Centre
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Step 3: hold test ADA in escrow on Cardano testnet, then check the signed receipt. Supplier eligibility is shown last and is simulated.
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
              onClick={() => loadSettlementData(activeProcurementId)}
              disabled={isLoading}
              title="Refresh settlement data"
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
        {error && <GatewayNotice message={error} onRetry={() => loadSettlementData(activeProcurementId)} />}

        {/* Loading State Skeleton (T9.10) */}
        {isLoading && !settlementData && !detail ? (
          <div aria-label="Loading settlement data" className="space-y-8 animate-pulse" aria-busy="true">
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
        ) : detail ? (
          <>
            <section aria-label="Cardano Escrow Settlement" className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">1. Escrow on Cardano testnet</h2>
              <p className="text-sm text-slate-700">Cardano testnet escrow (buyer-controlled prototype). Test ADA has no monetary value.</p>
              <StoredSettlementSummary detail={detail} />
            </section>
            <section aria-label="Verifiable Receipt" className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">2. Signed receipt</h2>
              {detail.receipt_id ? <ReceiptCard key={detail.receipt_id} receipt={{ receipt_id: detail.receipt_id, verified: false, tampered: false, key_fingerprint: '' }} isMockData={false} /> : <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700 shadow-sm">No stored verification receipt available.</p>}
            </section>
            <section aria-label="QuoteShield Separate Verification Evidence" className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">3. Quotation authenticity evidence (separate from receipt.v0)</h2>
              <QuoteShieldPanel
                authenticity={detail.quote_authenticity}
                quotesCount={detail.quotes.length}
                source="api"
                mode="evidence"
              />
            </section>
            <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between px-6 py-3 text-sm font-semibold text-slate-900">
                <span>Supplier eligibility check</span>
                <span className="text-xs font-normal text-slate-600">Simulated. Click to show.</span>
              </summary>
              <section aria-label="Midnight Verification" className="border-t border-slate-200 p-4"><p className="text-sm text-slate-800">Midnight eligibility not available from the stored procurement response. Issuer is simulated.</p></section>
            </details>
          </>
        ) : (
          <>
            {/* Escrow first, then receipt; eligibility last and collapsed (UI step 4, Blueprint 4.3, T9.7, T9.9, T9.3) */}
            <section aria-label="Cardano Escrow Settlement" className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">1. Escrow on Cardano testnet</h2>
              <CardanoEscrowCard
                cardano={settlementData?.cardano}
                procurementId={activeProcurementId}
                isMockData={true}
              />
            </section>

            <section aria-label="Verifiable Receipt" className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">2. Signed receipt</h2>
              <ReceiptCard receipt={settlementData?.receipt} isMockData={true} />
            </section>

            <section aria-label="QuoteShield Separate Verification Evidence" className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">3. Quotation authenticity evidence (separate from receipt.v0)</h2>
              <QuoteShieldPanel
                authenticity={null}
                quotesCount={0}
                source="mock"
                mode="evidence"
              />
            </section>

            <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between px-6 py-3 text-sm font-semibold text-slate-900">
                <span>Supplier eligibility check</span>
                <span className="text-xs font-normal text-slate-600">Simulated. Click to show.</span>
              </summary>
              <section aria-label="Midnight Verification" className="border-t border-slate-200 p-4">
                <MidnightCard data={settlementData?.midnight} isMockData={true} />
              </section>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
