'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import WorkflowGuidedHeader from '../components/WorkflowGuidedHeader';
import DataProvenanceBadge from '../components/ui/DataProvenanceBadge';
import PageHeader from '../components/ui/PageHeader';
import ProcurementSelector from '../components/ui/ProcurementSelector';
import {
  MetricCard,
  NoProcurementState,
  SkeletonLoader,
} from '../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../lib/procurement-context';

export default function OverviewPage() {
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

  const totalQuotes = detail?.quotes.length ?? 0;
  const verifiedQuotes = (detail?.quote_authenticity ?? []).filter((q) => q.status === 'VERIFIED').length;
  const pendingApprovals = (detail?.actions ?? []).filter((a) => a.status === 'PENDING_APPROVAL').length;
  const settlements = detail?.settlements.length ?? 0;

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Procurement Overview"
          subtitle="Follow the guided procurement flow from supplier quotes to owner approval, testnet escrow, and a verifiable receipt."
          breadcrumbs={[{ label: 'Workflow' }, { label: 'Overview' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
          actions={
            <Link
              href="/workspace"
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              New purchase request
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

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <SkeletonLoader rows={3} />
        ) : detail ? (
          <>
            <WorkflowGuidedHeader detail={detail} source={source} />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Procurement Status"
                value={detail.procurement.status}
                sublabel={detail.procurement.description.slice(0, 72)}
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Simulated LKR Budget"
                value={`LKR ${detail.procurement.budget}`}
                sublabel={`Remaining: LKR ${detail.budget && !('stub' in detail.budget) ? detail.budget.remaining_lkr : '—'} (not real money)`}
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Verified Quotations"
                value={`${verifiedQuotes} / ${totalQuotes}`}
                sublabel="Fraud check (QuoteShield AI)"
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Pending Approvals / Settlements"
                value={`${pendingApprovals} / ${settlements}`}
                sublabel="Buyer-controlled prototype escrow"
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
