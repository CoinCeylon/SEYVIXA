'use client';

import React from 'react';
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
          title="Midnight Verification"
          subtitle="Privacy-preserving supplier eligibility verification via Midnight Preview (Level 1 / Level 2)."
          breadcrumbs={[{ label: 'Blockchain & Settlement' }, { label: 'Midnight Verification' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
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
              title="No Midnight eligibility proofs recorded"
              description="No Midnight supplier eligibility verifications are stored for this procurement yet."
            />
          )
        ) : null}
      </div>
    </main>
  );
}
