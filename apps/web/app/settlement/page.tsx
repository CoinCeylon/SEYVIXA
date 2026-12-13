'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import { describeGatewayError } from '../../lib/gateway-status';
import { resolveSection, type SettlementSection } from '../../lib/journey';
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

function SettlementPageInner() {
  const searchParams = useSearchParams();
  const sectionMeta = resolveSection('/settlement', searchParams.get('section'));
  const activeSection = (sectionMeta?.id ?? 'escrow') as SettlementSection;

  const [activeProcurementId, setActiveProcurementId] = useState<string>('');
  const [settlementData, setSettlementData] = useState<SettlementData | null>(null);
  const [detail, setDetail] = useState<ProcurementDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const signedOut = error !== null && describeGatewayError(error).problem === 'signed-out';
  const [dataSource, setDataSource] = useState<'api' | 'mock' | null>(null);

  const loadSettlementData = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchSettlementWithFallback(id);
      if (res.source === 'mock' && res.error && /\b404\b/.test(res.error) && id !== DEFAULT_PROCUREMENT_ID) {
        window.sessionStorage.removeItem('seyvixa-procurement-id');
        setActiveProcurementId(DEFAULT_PROCUREMENT_ID);
        return;
      }
      if (res.source !== 'api') {
        // Never render hardcoded mock fixtures in the live UI — only real database data.
        setSettlementData(null);
        setDetail(null);
        setDataSource(null);
        setError(res.error ?? 'Could not reach the database gateway.');
        return;
      }
      setSettlementData(null);
      setDetail(res.data);
      setDataSource('api');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`Failed to load settlement centre data: ${msg}`);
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
    if (activeProcurementId) loadSettlementData(activeProcurementId);
  }, [activeProcurementId, loadSettlementData]);

  const handleExportEvidence = () => {
    const payload = detail
      ? {
          source: 'api',
          procurement_id: detail.procurement.id,
          actions: detail.actions,
          settlements: detail.settlements,
          receipt_id: detail.receipt_id,
        }
      : settlementData
      ? { source: 'mock', ...settlementData }
      : null;
    if (!payload) return;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `seyvixa-evidence-${(activeProcurementId || 'demo').slice(0, 8)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
        {/* Stitch Page Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold leading-8 tracking-[-0.02em] text-slate-900">
              {sectionMeta?.label ?? 'Settlement & Proof Centre'}
            </h1>
            <p className="text-sm text-slate-500">
              {sectionMeta?.description ?? 'Independent evidence: private supplier eligibility, the testnet escrow, and a signed receipt.'}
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
              onClick={() => loadSettlementData(activeProcurementId)}
              disabled={isLoading}
              title="Refresh settlement data"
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
              onClick={handleExportEvidence}
              disabled={!detail && !settlementData}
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
              Export evidence
            </button>
          </div>
        </div>

        {/* Error / Resilient Fallback Notice Banner */}
        {error && !signedOut && <GatewayNotice message={error} onRetry={() => loadSettlementData(activeProcurementId)} />}

        {/* Loading State Skeleton (T9.10) */}
        {signedOut ? (
          <SignInRequired onRetry={() => loadSettlementData(activeProcurementId)} />
        ) : isLoading && !settlementData && !detail ? (
          <div aria-label="Loading settlement data" className="space-y-6 animate-pulse" aria-busy="true">
            <p className="text-sm font-medium text-slate-700">
              Loading from the gateway. This gives up after 8 seconds.
            </p>
            <div className="h-48 rounded-lg border border-border bg-white p-6" />
            <div className="h-48 rounded-lg border border-border bg-white p-6" />
            <div className="h-36 rounded-lg border border-border bg-white p-6" />
          </div>
        ) : detail ? (
          <>
            {activeSection === 'escrow' && (
              <>
                <section aria-label="Cardano Escrow Settlement" className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">Escrow on Cardano testnet</h2>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-info/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-info">
                      <span className="h-1.5 w-1.5 rounded-full bg-info" aria-hidden="true" />
                      Cardano testnet escrow (buyer-controlled prototype)
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    A buyer-controlled prototype, not neutral or trustless. Test ADA has no monetary value.
                  </p>
                  <StoredSettlementSummary detail={detail} />
                </section>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Link
                    href="/settlement?section=receipt"
                    className="group flex items-center justify-between rounded-lg border border-border bg-white px-5 py-4 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">
                        Signed Receipt &amp; Audit
                      </p>
                      <p className="text-xs text-slate-500">
                        Verify cryptographic receipt.v0 and QuoteShield authenticity evidence.
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-accent-deep">Open →</span>
                  </Link>
                  <Link
                    href="/settlement?section=eligibility"
                    className="group flex items-center justify-between rounded-lg border border-border bg-white px-5 py-4 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">
                        Supplier Eligibility (ZK)
                      </p>
                      <p className="text-xs text-slate-500">
                        {detail.midnight_verifications?.[0]?.verification_level_label ??
                          'Inspect Midnight zero-knowledge eligibility disclosure (simulated issuer).'}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-accent-deep">Open →</span>
                  </Link>
                </div>
              </>
            )}

            {activeSection === 'receipt' && (
              <div className="space-y-6">
                <section aria-label="Verifiable Receipt" className="space-y-3">
                  <h2 className="text-base font-semibold text-slate-900">Signed receipt</h2>
                  {detail.receipt_id ? (
                    <ReceiptCard
                      key={detail.receipt_id}
                      receipt={{
                        receipt_id: detail.receipt_id,
                        verified: false,
                        tampered: false,
                        key_fingerprint: '',
                      }}
                      isMockData={false}
                    />
                  ) : (
                    <p className="rounded-lg border border-border bg-white p-6 text-sm text-slate-600">
                      No stored verification receipt available.
                    </p>
                  )}
                </section>
                <section aria-label="QuoteShield Separate Verification Evidence" className="space-y-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    Quotation authenticity evidence (separate from receipt.v0)
                  </h2>
                  <QuoteShieldPanel
                    authenticity={detail.quote_authenticity}
                    quotesCount={detail.quotes.length}
                    source="api"
                    mode="evidence"
                  />
                </section>
              </div>
            )}

            {activeSection === 'eligibility' && (
              <section aria-label="Midnight Verification" className="rounded-lg border border-border bg-white p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">Supplier eligibility check</h2>
                  <span className="rounded-full bg-warn/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-warn">
                    {detail.midnight_verifications?.[0]?.verification_level_label ?? 'Simulated issuer'}
                  </span>
                </div>
                {detail.midnight_verifications && detail.midnight_verifications.length > 0 ? (
                  <MidnightCard evidence={detail.midnight_verifications[0]} isMockData={false} />
                ) : (
                  <p className="text-sm text-slate-700">
                    Midnight eligibility not available from the stored procurement response. Issuer is simulated.
                  </p>
                )}
              </section>
            )}
          </>
        ) : (
          <>
            {activeSection === 'escrow' && (
              <section aria-label="Cardano Escrow Settlement" className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">Escrow on Cardano testnet</h2>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-info/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-info">
                    <span className="h-1.5 w-1.5 rounded-full bg-info" aria-hidden="true" />
                    Cardano testnet escrow (buyer-controlled prototype)
                  </span>
                </div>
                <CardanoEscrowCard
                  cardano={settlementData?.cardano}
                  procurementId={activeProcurementId}
                  isMockData={true}
                />
              </section>
            )}

            {activeSection === 'receipt' && (
              <div className="space-y-6">
                <section aria-label="Verifiable Receipt" className="space-y-3">
                  <h2 className="text-base font-semibold text-slate-900">Signed receipt</h2>
                  <ReceiptCard receipt={settlementData?.receipt} isMockData={true} />
                </section>

                <section aria-label="QuoteShield Separate Verification Evidence" className="space-y-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    Quotation authenticity evidence (separate from receipt.v0)
                  </h2>
                  <QuoteShieldPanel
                    authenticity={null}
                    quotesCount={0}
                    source="mock"
                    mode="evidence"
                  />
                </section>
              </div>
            )}

            {activeSection === 'eligibility' && (
              <section aria-label="Midnight Verification" className="rounded-lg border border-border bg-white p-5">
                <MidnightCard data={settlementData?.midnight} isMockData={true} />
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

export default function SettlementPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-slate-500">Loading settlement centre…</main>}>
      <SettlementPageInner />
    </Suspense>
  );
}
