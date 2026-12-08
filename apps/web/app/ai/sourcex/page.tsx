'use client';

import React, { useState } from 'react';
import type { SourceXCandidate } from '@seyvixa/shared';
import GatewayNotice from '../../components/GatewayNotice';
import SignInRequired from '../../components/SignInRequired';
import SourceXPanel from '../../components/SourceXPanel';
import DataProvenanceBadge, {
  deriveProvenanceFromSourceXRun,
} from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import {
  DetailDrawer,
  EvidencePanel,
  MetricCard,
  NoProcurementState,
  SkeletonLoader,
} from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

export default function SourceXModulePage() {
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

  const [inspectedCandidate, setInspectedCandidate] = useState<SourceXCandidate | null>(null);

  const latestRun = detail?.sourcex_history?.[0] ?? null;
  const prov = deriveProvenanceFromSourceXRun(latestRun);
  const candidates = latestRun?.candidates ?? [];

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="SourceX AI"
          subtitle="Live Sri Lankan supplier research, DNS-pinned HTTPS evidence extraction, duplicate detection, and 6-stage lifecycle classification. Discovered suppliers are never automatically verified."
          breadcrumbs={[
            { label: 'AI Intelligence', href: '/ai' },
            { label: 'SourceX AI' },
          ]}
          badge={
            <DataProvenanceBadge
              state={prov.state}
              timestamp={prov.timestamp}
              reason={prov.reason}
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
            {/* Real-data metrics derived strictly from latest run */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Discovered Candidates"
                value={latestRun ? latestRun.candidates.length : null}
                sublabel="Public web listings (unconfirmed)"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
              <MetricCard
                label="Sources Retrieved"
                value={latestRun ? latestRun.metrics.sources_retrieved : null}
                sublabel="DNS-pinned HTTPS fetches"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
              <MetricCard
                label="Duplicates Merged"
                value={latestRun ? latestRun.metrics.duplicates_merged : null}
                sublabel="Normalized URL / hash / domain"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
              <MetricCard
                label="Prompt-Injection Signals"
                value={latestRun ? latestRun.metrics.injection_signals : null}
                sublabel="Quarantined untrusted directives"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
            </div>

            {/* Full Interactive Research Workspace */}
            <SourceXPanel
              detail={detail}
              source={source === 'api' ? 'api' : 'mock'}
              onDiscoveryComplete={refresh}
            />

            {/* Quick Evidence Inspector Triggers */}
            {candidates.length > 0 && (
              <section className="rounded-xl border border-border bg-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    Escaped Plain-Text Source Evidence Inspector
                  </h2>
                  <DataProvenanceBadge state={prov.state} timestamp={prov.timestamp} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Inspect any discovered supplier&apos;s raw claim provenance and sanitized excerpt as escaped plain text (never rendered as active HTML).
                </p>
                <div className="flex flex-wrap gap-2">
                  {candidates.map((c) => (
                    <button
                      key={c.candidate_id}
                      type="button"
                      onClick={() => setInspectedCandidate(c)}
                      className="rounded-md border border-border bg-muted px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand"
                    >
                      Inspect {c.supplier_name}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <DetailDrawer
              open={inspectedCandidate !== null}
              title={inspectedCandidate ? `Source Evidence — ${inspectedCandidate.supplier_name}` : 'Source Evidence'}
              onClose={() => setInspectedCandidate(null)}
            >
              {inspectedCandidate && (
                <div className="space-y-4">
                  <EvidencePanel
                    title={inspectedCandidate.product_name}
                    sourceUrl={inspectedCandidate.source_urls[0] ?? null}
                    retrievedAt={inspectedCandidate.retrieved_at}
                    contentHash={inspectedCandidate.content_sha256}
                    plainText={
                      inspectedCandidate.product_description ??
                      'No extracted text excerpt available for this listing.'
                    }
                    provenance={prov.state}
                    untrusted
                  />
                  <div className="space-y-2 text-xs">
                    <h3 className="font-semibold text-foreground">
                      Claim Provenance ({inspectedCandidate.evidence_claims.length})
                    </h3>
                    {inspectedCandidate.evidence_claims.map((cl, idx) => (
                      <div key={idx} className="rounded border border-border bg-muted p-2.5 space-y-1">
                        <p className="font-mono text-[11px] font-semibold text-foreground">
                          {cl.field}: {cl.value}
                        </p>
                        <p className="text-[11px] text-muted-foreground break-all">{cl.source_url}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">{cl.retrieved_at}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </DetailDrawer>
          </>
        ) : null}
      </div>
    </main>
  );
}
