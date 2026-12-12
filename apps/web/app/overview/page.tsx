'use client';

import React from 'react';
import Link from 'next/link';
import GatewayNotice from '../components/GatewayNotice';
import SignInRequired from '../components/SignInRequired';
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
  const decisions = detail?.decision_log.length ?? 0;
  const settlements = detail?.settlements.length ?? 0;

  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Executive Overview"
          subtitle="High-level operational status for the active procurement across SEYVIXA's AI Intelligence, Policy Gateway, and Settlement layers."
          breadcrumbs={[{ label: 'Main Workspace' }, { label: 'Overview' }]}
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
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Procurement Status"
                value={detail.procurement.status}
                sublabel={detail.procurement.description.slice(0, 72)}
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Budget Ceiling"
                value={`LKR ${detail.procurement.budget}`}
                sublabel={`Remaining: LKR ${detail.budget && !('stub' in detail.budget) ? detail.budget.remaining_lkr : '—'}`}
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Verified Quotations"
                value={`${verifiedQuotes} / ${totalQuotes}`}
                sublabel="QuoteShield server verification"
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
              <MetricCard
                label="Gateway Decisions / Settlements"
                value={`${decisions} / ${settlements}`}
                sublabel="Active procurement records"
                provenance={source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  title: 'AI Intelligence Overview',
                  desc: 'Inspect all 6 AI modules, provenance badges, and cross-module activity.',
                  href: '/ai',
                },
                {
                  title: 'Procurement Workspace',
                  desc: 'Create requests, run the 14-step workflow, and compare supplier quotes.',
                  href: '/workspace',
                },
                {
                  title: 'Trust & Approval Centre',
                  desc: 'Review Policy Gateway decisions, agent permissions, and approve purchases.',
                  href: '/trust',
                },
                {
                  title: 'Settlement & Proof Centre',
                  desc: 'Track Cardano Preprod escrow, Midnight eligibility, and signed receipts.',
                  href: '/settlement',
                },
              ].map((card) => (
                <Link
                  key={card.href}
                  href={card.href}
                  className="group flex flex-col justify-between rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50"
                >
                  <div>
                    <h2 className="text-sm font-semibold text-foreground group-hover:text-[var(--brand-text)]">
                      {card.title}
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      {card.desc}
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)]">
                    Open <span aria-hidden="true">→</span>
                  </span>
                </Link>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
