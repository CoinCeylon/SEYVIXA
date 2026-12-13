'use client';

import React, { useState } from 'react';
import GatewayNotice from '../../components/GatewayNotice';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import {
  EmptyState,
  EvidencePanel,
  ModuleStatusPill,
  NoProcurementState,
  SkeletonLoader,
  Timeline,
} from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

type ExplorerSelection =
  | { kind: 'quote'; id: string }
  | { kind: 'grant'; id: string }
  | { kind: 'decision'; id: string };

export default function TrustRagModulePage() {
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

  const [selection, setSelection] = useState<ExplorerSelection | null>(null);

  const provenanceState = source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED';
  const deniedEvents = (detail?.decision_log ?? []).filter((d) => d.decision === 'DENY');
  const trustRagStepEvents = (detail?.workflow?.events ?? []).filter((e) => e.step_name === 'TRUST_RAG');

  const resolvedSelection: ExplorerSelection | null =
    selection ??
    (detail?.quotes[0]
      ? { kind: 'quote', id: detail.quotes[0].id }
      : detail?.decision_log[0]
        ? { kind: 'decision', id: detail.decision_log[0].id }
        : null);

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Evidence lookup"
          productSubtitle="TrustRAG"
          subtitle="Inspect owner-scoped quotations, active grant scopes, and Policy Gateway access decisions."
          breadcrumbs={[
            { label: 'Advanced / Evidence', href: '/ai' },
            { label: 'Evidence lookup' },
          ]}
          badge={
            <DataProvenanceBadge
              state={provenanceState}
              reason="No ad-hoc live RAG query HTTP endpoint; displays owner-scoped gateway state"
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
          /* Explorer Layout: Source Tree (Left) | Escaped Evidence Viewer (Center) | Access Context (Right) */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Source Tree */}
            <aside className="lg:col-span-3 rounded-xl border border-border bg-card p-4 space-y-4 text-xs">
              <div>
                <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Authorized Sources ({detail.quotes.length})
                </h2>
                <ul className="space-y-1">
                  {detail.quotes.map((q) => (
                    <li key={q.id}>
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: 'quote', id: q.id })}
                        className={`w-full rounded px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors ${
                          resolvedSelection?.kind === 'quote' && resolvedSelection.id === q.id
                            ? 'bg-brand-tint text-brand-text font-semibold'
                            : 'text-foreground hover:bg-muted'
                        }`}
                      >
                        quote/{q.id.slice(0, 8)} (LKR {q.amount})
                      </button>
                    </li>
                  ))}
                  {detail.quotes.length === 0 && (
                    <li className="text-muted-foreground">No stored quotes.</li>
                  )}
                </ul>
              </div>

              <div>
                <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Gateway Decision Log ({detail.decision_log.length})
                </h2>
                <ul className="space-y-1 max-h-56 overflow-y-auto">
                  {detail.decision_log.slice(0, 12).map((d) => (
                    <li key={d.id}>
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: 'decision', id: d.id })}
                        className={`w-full rounded px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors ${
                          resolvedSelection?.kind === 'decision' && resolvedSelection.id === d.id
                            ? 'bg-brand-tint text-brand-text font-semibold'
                            : 'text-foreground hover:bg-muted'
                        }`}
                      >
                        [{d.decision}] {d.resource}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>

            {/* Center: Escaped Plain-Text Evidence Viewer */}
            <section className="lg:col-span-6 space-y-4">
              {resolvedSelection?.kind === 'quote' ? (
                (() => {
                  const q = detail.quotes.find((x) => x.id === resolvedSelection.id);
                  return q ? (
                    <EvidencePanel
                      title={`Owner-Scoped Quotation Evidence — ${q.id}`}
                      plainText={JSON.stringify(q.quote_data ?? {}, null, 2)}
                      provenance={provenanceState}
                      untrusted
                    />
                  ) : null;
                })()
              ) : resolvedSelection?.kind === 'decision' ? (
                (() => {
                  const d = detail.decision_log.find((x) => x.id === resolvedSelection.id);
                  return d ? (
                    <EvidencePanel
                      title={`Gateway Decision Log Entry — ${d.action} (${d.decision})`}
                      retrievedAt={d.created_at}
                      plainText={JSON.stringify(d, null, 2)}
                      provenance={provenanceState}
                      untrusted={false}
                    />
                  ) : null;
                })()
              ) : (
                <EmptyState
                  title="Select a source item"
                  description="Choose a quotation or Gateway decision log entry from the left source tree to inspect its escaped evidence."
                />
              )}

              <section className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-semibold text-foreground">
                  TRUST_RAG Workflow Retrieval Trace &amp; Gateway Decision Log
                </h2>
                <Timeline
                  items={
                    trustRagStepEvents.length > 0
                      ? trustRagStepEvents.map((ev) => ({
                          id: ev.id,
                          title: `TRUST_RAG (${ev.status})`,
                          timestamp: ev.created_at,
                          detail: String((ev.detail as Record<string, unknown>)?.summary ?? 'Retrieval step executed'),
                        }))
                      : detail.decision_log.slice(0, 6).map((d) => ({
                          id: d.id,
                          title: `Gateway Decision: ${d.decision} — ${d.resource}`,
                          timestamp: d.created_at,
                          detail: `Action: ${d.action} · Reason: ${d.reason_code}`,
                        }))
                  }
                  emptyMessage="No TrustRAG workflow events or Gateway decisions recorded yet."
                />
              </section>
            </section>

            {/* Right: Access Context & Security-Event Indicators */}
            <aside className="lg:col-span-3 space-y-4 text-xs">
              <section className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h2 className="font-semibold text-foreground">Access Context</h2>
                <p className="text-[11px] text-muted-foreground">
                  Protected resources (e.g. <code className="font-mono">payroll.csv</code>) are blocked by Policy Gateway before entering agent context.
                </p>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Active Grants</span>
                    <ModuleStatusPill
                      label={String(detail.permissions.filter((p) => p.revoked_at === null).length)}
                      tone="success"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Denied Access Blocks</span>
                    <ModuleStatusPill
                      label={String(deniedEvents.length)}
                      tone={deniedEvents.length > 0 ? 'danger' : 'neutral'}
                    />
                  </div>
                </div>
              </section>

              <section className="rounded-xl border border-border bg-card p-4 space-y-2">
                <h2 className="font-semibold text-foreground">Active Agent Scopes</h2>
                {detail.permissions.map((p) => (
                  <div key={p.grant_id} className="rounded border border-border bg-muted p-2 space-y-1">
                    <p className="font-mono text-[10px] font-semibold text-foreground">
                      Grant {p.grant_id.slice(0, 8)} · {p.revoked_at ? 'REVOKED' : 'ACTIVE'}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground break-words">
                      {p.scopes.join(', ')}
                    </p>
                  </div>
                ))}
              </section>
            </aside>
          </div>
        ) : null}
      </div>
    </main>
  );
}
