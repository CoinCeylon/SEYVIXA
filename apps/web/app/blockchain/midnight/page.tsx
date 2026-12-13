'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../../components/GatewayNotice';
import MidnightCard from '../../components/MidnightCard';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import { EmptyState, NoProcurementState, SkeletonLoader } from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

export default function MidnightVerificationPage() {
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

  const verifications = detail?.midnight_verifications ?? [];

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Supplier eligibility check"
          productSubtitle="Midnight"
          subtitle="Check whether the supplier holds a valid eligibility proof (simulated issuer; Level 1 Preview or Level 2 fallback)."
          breadcrumbs={[{ label: 'Workflow', href: '/overview' }, { label: 'Supplier check' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
          actions={
            <Link
              href="/approvals"
              className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-brand-on hover:bg-brand-hover"
            >
              Next: Approvals →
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
          verifications.length > 0 ? (
            <div className="space-y-4">
              {verifications.map((ev) => (
                <MidnightCard key={ev.id} evidence={ev} isMockData={source !== 'api'} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No supplier eligibility checks recorded yet"
              description="No Midnight eligibility proofs are stored for this procurement yet. Review your supplier quotes or proceed to Settlement to inspect demo proof disclosures."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link
                    href="/quotations"
                    className="rounded-md border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    Review quotations
                  </Link>
                  <Link
                    href="/approvals"
                    className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover"
                  >
                    Continue to Approvals →
                  </Link>
                </div>
              }
            />
          )
        ) : null}
      </div>
    </main>
  );
}
