'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import ApprovalPanel from '../components/ApprovalPanel';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import DataProvenanceBadge from '../components/ui/DataProvenanceBadge';
import PageHeader from '../components/ui/PageHeader';
import ProcurementSelector from '../components/ui/ProcurementSelector';
import { NoProcurementState, SkeletonLoader } from '../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../lib/procurement-context';

export default function ApprovalsPage() {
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

  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');
  const activeQuoteId = selectedQuoteId || detail?.quotes[0]?.id || '';

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Approvals"
          subtitle="Review the exact purchase action and sign with your Cardano wallet before locking buyer-controlled prototype escrow."
          breadcrumbs={[{ label: 'Workflow', href: '/overview' }, { label: 'Approvals' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
          actions={
            <>
              <Link
                href="/trust"
                className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                Policy &amp; grants
              </Link>
              <Link
                href="/settlement"
                className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-brand-on hover:bg-brand-hover"
              >
                Next: Escrow &amp; Settlement →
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
          <ApprovalPanel
            procurementId={detail.procurement.id}
            quotes={detail.quotes}
            selectedQuoteBinding={
              detail.quote_authenticity?.find((q) => q.quote_id === activeQuoteId) ?? null
            }
            quoteId={activeQuoteId}
            onSelectQuoteId={setSelectedQuoteId}
            isMockSource={source !== 'api'}
            isLoading={loading}
          />
        ) : null}
      </div>
    </main>
  );
}
