'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../../components/GatewayNotice';
import ReceiptCard from '../../components/ReceiptCard';
import '../../components/receipt-document.css';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import { NoProcurementState } from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

function ReceiptDocumentSkeleton() {
  return (
    <div
      aria-label="Loading receipt document"
      aria-busy="true"
      className="grid grid-cols-1 gap-6 lg:grid-cols-12 animate-pulse"
    >
      <div className="rounded-xl border border-border bg-card p-5 space-y-4 lg:col-span-5">
        <div className="h-10 rounded-md bg-muted" />
        <div className="h-16 rounded-md bg-muted" />
        <div className="space-y-2.5">
          <div className="h-4 rounded bg-muted" />
          <div className="h-4 rounded bg-muted" />
          <div className="h-4 rounded bg-muted" />
          <div className="h-4 rounded bg-muted" />
        </div>
        <div className="h-20 rounded-md bg-muted" />
      </div>
      <div className="rounded-xl border border-border bg-card p-5 space-y-3 lg:col-span-7">
        <div className="h-10 rounded-md bg-muted" />
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="h-16 rounded-lg bg-muted" />
        ))}
      </div>
    </div>
  );
}

export default function DigitalReceiptsPage() {
  const {
    procurementId,
    setProcurementId,
    clearProcurement,
    detail,
    source,
    loading,
    error,
    signedOut,
    refresh,
  } = useActiveProcurement();

  const headerBadge = !detail ? (
    <DataProvenanceBadge state={error ? 'FAILED' : 'UNAVAILABLE'} reason={error} />
  ) : source !== 'api' ? (
    <DataProvenanceBadge state="CACHED" />
  ) : (
    <span
      title="Receipts are verified via deterministic Ed25519 cryptography and Cardano Preprod state (not an AI fallback)."
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold"
      style={{
        borderColor: 'var(--sx-brand)',
        backgroundColor: 'var(--sx-brand-tint)',
        color: 'var(--sx-brand-text)',
      }}
    >
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M8 2 13 4v4c0 3.2-2.1 5.4-5 6-2.9-.6-5-2.8-5-6V4l5-2Z" strokeLinejoin="round" />
      </svg>
      CRYPTOGRAPHIC RECEIPT
    </span>
  );

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <div className="sx-no-print space-y-5">
          <PageHeader
            title="Receipts"
            productSubtitle="receipt.v0"
            subtitle="Inspect and verify the signed procurement receipt against the published SEYVIXA key and Cardano Preprod settlement."
            breadcrumbs={[{ label: 'Workflow', href: '/overview' }, { label: 'Receipts' }]}
            badge={headerBadge}
            actions={
              <Link
                href="/overview"
                className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                Back to Overview
              </Link>
            }
          />

          <ProcurementSelector
            procurementId={procurementId}
            onSelect={setProcurementId}
            onClear={clearProcurement}
            onRefresh={refresh}
            loading={loading}
          />

          {error && !signedOut && <GatewayNotice message={error} onRetry={refresh} />}
        </div>

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <ReceiptDocumentSkeleton />
        ) : detail?.receipt_id ? (
          <ReceiptCard
            key={detail.receipt_id}
            receipt={{
              receipt_id: detail.receipt_id,
              verified: false,
              tampered: false,
              key_fingerprint: '',
            }}
            detail={detail}
            isMockData={source !== 'api'}
          />
        ) : (
          <section
            aria-label="Procurement not yet settled"
            className="rounded-xl border border-amber-600/35 bg-card p-6 sm:p-8"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-700/35 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                  NOT SETTLED · NO RECEIPT YET
                </span>
                <h2 className="text-base font-semibold text-foreground">
                  No stored verification receipt for this procurement
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                  Procurement <code className="font-mono text-foreground">{procurementId}</code> has not completed
                  settlement confirmation yet. A signed <code className="font-mono text-foreground">receipt.v0</code>{' '}
                  document is generated automatically once the Cardano Preprod escrow release or refund confirms on-chain.
                </p>
              </div>
              <Link
                href="/settlement"
                className="inline-flex shrink-0 items-center justify-center rounded-md px-4 py-2 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                style={{ backgroundColor: 'var(--sx-brand)', color: 'var(--sx-brand-on)' }}
              >
                Go to Escrow &amp; Settlement →
              </Link>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
