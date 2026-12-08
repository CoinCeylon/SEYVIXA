'use client';

import React from 'react';
import GatewayNotice from '../../components/GatewayNotice';
import ReceiptCard from '../../components/ReceiptCard';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import { EmptyState, NoProcurementState, SkeletonLoader } from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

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

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Digital Receipts"
          subtitle="Signed, tamper-evident verification receipts (`receipt.v0`) for settled procurements."
          breadcrumbs={[{ label: 'Blockchain & Settlement' }, { label: 'Digital Receipts' }]}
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
        ) : detail?.receipt_id ? (
          <ReceiptCard
            key={detail.receipt_id}
            receipt={{
              receipt_id: detail.receipt_id,
              verified: false,
              tampered: false,
              key_fingerprint: '',
            }}
            isMockData={source !== 'api'}
          />
        ) : (
          <EmptyState
            title="No stored verification receipt"
            description="Complete owner approval and settlement execution to generate a signed receipt for this procurement."
          />
        )}
      </div>
    </main>
  );
}
