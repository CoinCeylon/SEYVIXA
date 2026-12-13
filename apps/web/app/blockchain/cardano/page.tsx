'use client';

import React from 'react';
import Link from 'next/link';
import { StoredSettlementSummary } from '../../components/CardanoEscrowCard';
import GatewayNotice from '../../components/GatewayNotice';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import { NoProcurementState, SkeletonLoader } from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

export default function CardanoEscrowPage() {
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
          title="Escrow details"
          productSubtitle="Cardano Preprod"
          subtitle="Inspect buyer-controlled prototype escrow status, UTxO references, and reconciliation on Cardano testnet (test ADA is not payment)."
          breadcrumbs={[{ label: 'Advanced / Evidence', href: '/settlement' }, { label: 'Escrow details' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
          actions={
            <Link
              href="/settlement"
              className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-brand-on hover:bg-brand-hover"
            >
              Open Settlement →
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
          <StoredSettlementSummary detail={detail} />
        ) : null}
      </div>
    </main>
  );
}
