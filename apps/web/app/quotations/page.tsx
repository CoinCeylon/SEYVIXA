'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../components/GatewayNotice';
import QuoteShieldPanel from '../components/QuoteShieldPanel';
import QuoteTable from '../components/QuoteTable';
import SignInRequired from '../components/SignInRequired';
import DataProvenanceBadge from '../components/ui/DataProvenanceBadge';
import PageHeader from '../components/ui/PageHeader';
import ProcurementSelector from '../components/ui/ProcurementSelector';
import { EmptyState, NoProcurementState, SkeletonLoader } from '../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../lib/procurement-context';

export default function QuotationsPage() {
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

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Quotations"
          subtitle="Compare supplier offers and fraud check statuses before checking eligibility or approving a purchase."
          breadcrumbs={[{ label: 'Workflow', href: '/overview' }, { label: 'Quotations' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
          actions={
            <>
              <Link
                href="/ai/quoteshield"
                className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                Fraud check (QuoteShield AI)
              </Link>
              <Link
                href="/blockchain/midnight"
                className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-brand-on hover:bg-brand-hover"
              >
                Next: Supplier check →
              </Link>
            </>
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

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <SkeletonLoader rows={3} />
        ) : detail ? (
          detail.quotes.length === 0 ? (
            <EmptyState
              title="No supplier quotations recorded yet"
              description="Discover suppliers or submit a supplier quote before checking eligibility and approving a purchase."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link
                    href="/suppliers"
                    className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover"
                  >
                    Find suppliers →
                  </Link>
                  <Link
                    href="/ai/quoteshield"
                    className="rounded-md border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    Submit a quotation
                  </Link>
                </div>
              }
            />
          ) : (
            <>
              <QuoteShieldPanel
                authenticity={detail.quote_authenticity}
                quotesCount={detail.quotes.length}
                source={source === 'api' ? 'api' : 'mock'}
                mode="evidence"
              />
              <QuoteTable
                quotes={detail.quotes.map((q) => ({
                  ...q,
                  quote_data: (q.quote_data && typeof q.quote_data === 'object' && !Array.isArray(q.quote_data)
                    ? q.quote_data
                    : {}) as Record<string, unknown>,
                }))}
                quoteAuthenticity={detail.quote_authenticity}
              />
            </>
          )
        ) : null}
      </div>
    </main>
  );
}
