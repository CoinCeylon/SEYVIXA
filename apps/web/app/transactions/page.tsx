'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
import DataProvenanceBadge from '../components/ui/DataProvenanceBadge';
import DataTable from '../components/ui/DataTable';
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

export default function TransactionsPage() {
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
          title="Transactions"
          subtitle="Stored purchase actions, budget reservations, and settlement records for the active procurement."
          breadcrumbs={[{ label: 'Main Workspace' }, { label: 'Transactions' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
          actions={
            <Link
              href="/settlement"
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              Settlement Centre →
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
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <MetricCard
                label="Stored Actions"
                value={`${detail.actions.length}`}
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Settlements"
                value={`${detail.settlements.length}`}
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Committed Budget"
                value={
                  detail.budget && !('stub' in detail.budget)
                    ? `LKR ${detail.budget.committed_lkr}`
                    : null
                }
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
            </div>

            <section className="rounded-xl border border-border bg-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-foreground">Stored Actions</h2>
              <DataTable
                caption="Stored procurement actions"
                rows={detail.actions}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'id', header: 'Action ID', render: (r) => <span className="font-mono text-xs">{r.id}</span> },
                  { key: 'type', header: 'Type', render: (r) => <span className="font-mono text-xs">{r.action_type}</span> },
                  { key: 'status', header: 'Status', render: (r) => <span className="font-mono text-xs">{r.status}</span> },
                  { key: 'ref', header: 'External Ref', render: (r) => <span className="font-mono text-xs">{r.external_ref ?? '—'}</span> },
                ]}
              />
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
