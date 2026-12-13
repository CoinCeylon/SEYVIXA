'use client';

import React, { useState } from 'react';
import ActionTwinPanel from '../../components/ActionTwinPanel';
import GatewayNotice from '../../components/GatewayNotice';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge, {
  deriveProvenanceFromActionTwin,
} from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import {
  MetricCard,
  NoProcurementState,
  SkeletonLoader,
  Timeline,
} from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

// Security invariant: ActionTwin AI NEVER imports or invokes /api/actions/execute,
// /api/approvals, or any settlement endpoint. Strictly read-only dry-run simulation only.

export default function ActionTwinModulePage() {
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
  const latestSim = detail?.action_twin ?? null;
  const activeQuoteId = selectedQuoteId || latestSim?.context.quote_id || detail?.quotes[0]?.id || '';
  const prov = deriveProvenanceFromActionTwin(latestSim);

  const isExpired =
    latestSim !== null && Date.parse(latestSim.snapshot_expires_at) <= Date.now();

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        {/* Persistent, unmissable SIMULATED — NOT EXECUTED banner on every screen & state */}
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-amber-500/70 bg-amber-500/15 px-4 py-2.5 text-xs font-semibold text-amber-950 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 font-mono">
            <span aria-hidden="true">⚠</span>
            <span>SIMULATED — NOT EXECUTED</span>
          </div>
          <span className="font-normal">
            Read-only dry-run digital twin via POST /api/actions/simulate. Zero budget reservations, zero approvals consumed, zero funds moved.
          </span>
        </div>

        <PageHeader
          title="Dry-run preview"
          productSubtitle="ActionTwin AI"
          subtitle="Preview budget impact and policy checks in read-only mode before signing an approval. Zero funds moved."
          breadcrumbs={[
            { label: 'Advanced / Evidence', href: '/ai' },
            { label: 'Dry-run preview' },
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

        {isExpired && (
          <div role="alert" className="rounded-lg border border-amber-600/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200">
            <strong>Simulation snapshot expired (120s TTL):</strong> Re-run the dry-run preview below to revalidate current authoritative state before authorizing any action.
          </div>
        )}

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <SkeletonLoader rows={3} />
        ) : detail ? (
          <>
            {/* Scenario Before / After Impact Summary */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Dry-Run Verdict"
                value={latestSim?.simulation_outcome ?? null}
                sublabel="Deterministic policy preview"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
              <MetricCard
                label="Available Budget (Before)"
                value={
                  latestSim?.financial_impact.available_budget_lkr
                    ? `LKR ${latestSim.financial_impact.available_budget_lkr}`
                    : null
                }
                sublabel="Simulated LKR (before preview)"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
              <MetricCard
                label="Proposed Expenditure"
                value={
                  latestSim?.financial_impact.proposed_expenditure_lkr
                    ? `LKR ${latestSim.financial_impact.proposed_expenditure_lkr}`
                    : null
                }
                sublabel="Hypothetical / preview amount"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
              <MetricCard
                label="Projected Remaining (After)"
                value={
                  latestSim?.financial_impact.projected_remaining_lkr
                    ? `LKR ${latestSim.financial_impact.projected_remaining_lkr}`
                    : null
                }
                sublabel="Projected balance if later authorized"
                provenance={prov.state}
                provenanceTimestamp={prov.timestamp}
              />
            </div>

            {/* Interactive Dry-Run Scenario Panel */}
            <ActionTwinPanel
              procurementId={detail.procurement.id}
              detail={detail}
              selectedQuoteId={activeQuoteId}
              onSelectQuoteId={setSelectedQuoteId}
              isMockSource={source !== 'api'}
            />

            {/* Simulation Timeline */}
            <section className="rounded-xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Simulation Timeline</h2>
                <DataProvenanceBadge state={prov.state} timestamp={prov.timestamp} />
              </div>
              <Timeline
                items={
                  latestSim
                    ? [
                        {
                          id: latestSim.simulation_id,
                          title: `Dry-run preview: ${latestSim.simulation_outcome} (${latestSim.is_hypothetical ? 'What-If' : 'Baseline'})`,
                          timestamp: latestSim.evaluated_at,
                          detail: `Snapshot fingerprint ${latestSim.snapshot_fingerprint.slice(0, 14)}… · Expires ${latestSim.snapshot_expires_at} · SIMULATED — NOT EXECUTED`,
                          badge: <DataProvenanceBadge state="SIMULATED" timestamp={latestSim.evaluated_at} />,
                        },
                      ]
                    : []
                }
                emptyMessage="No dry-run simulation snapshots recorded for this procurement yet."
              />
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
