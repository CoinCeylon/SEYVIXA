'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import SourceXPanel from '../components/SourceXPanel';
import DataProvenanceBadge, {
  deriveProvenanceFromSourceXRun,
} from '../components/ui/DataProvenanceBadge';
import PageHeader from '../components/ui/PageHeader';
import ProcurementSelector from '../components/ui/ProcurementSelector';
import { NoProcurementState, SkeletonLoader } from '../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../lib/procurement-context';

export default function SuppliersPage() {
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

  const latestRun = detail?.sourcex_history?.[0] ?? null;
  const prov = deriveProvenanceFromSourceXRun(latestRun);

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Suppliers"
          subtitle="Discovered suppliers and evidence records for the active procurement, powered by SourceX AI."
          breadcrumbs={[{ label: 'Main Workspace' }, { label: 'Suppliers' }]}
          badge={<DataProvenanceBadge state={prov.state} timestamp={prov.timestamp} />}
          actions={
            <Link
              href="/ai/sourcex"
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Open SourceX AI Workspace →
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
          <SourceXPanel
            detail={detail}
            source={source === 'api' ? 'api' : 'mock'}
            onDiscoveryComplete={refresh}
          />
        ) : null}
      </div>
    </main>
  );
}
