'use client';

import React from 'react';
import AgentControlPlanePanel from '../../components/AgentControlPlanePanel';
import GatewayNotice from '../../components/GatewayNotice';
import PermissionsTable from '../../components/PermissionsTable';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import { NoProcurementState, SkeletonLoader } from '../../components/ui/Primitives';
import { procurementAgents } from '../../../lib/api';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

export default function AgentPermissionsPage() {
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

  const agents = detail ? procurementAgents(detail) : [];
  const grants = detail ? detail.permissions.map((p) => ({ ...p, id: p.grant_id })) : [];

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Agent Permissions"
          subtitle="Scoped, time-bounded, revocable capability grants enforced by the SEYVIXA Policy Gateway."
          breadcrumbs={[{ label: 'Trust & Security' }, { label: 'Agent Permissions' }]}
          badge={
            <DataProvenanceBadge
              state={!detail ? 'UNAVAILABLE' : source === 'api' ? 'DETERMINISTIC FALLBACK' : 'CACHED'}
            />
          }
        />

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : (
          <>
            <AgentControlPlanePanel />

            <div className="border-t border-slate-200 pt-6 dark:border-slate-800">
              <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Procurement Grants Snapshot
              </h2>
              <ProcurementSelector
                procurementId={procurementId}
                onSelect={setProcurementId}
                onClear={clearProcurement}
                onRefresh={refresh}
                loading={loading}
              />
            </div>

            {error && <GatewayNotice message={error} onRetry={refresh} />}

            {!procurementId ? (
              <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
            ) : loading && !detail ? (
              <SkeletonLoader rows={3} />
            ) : detail ? (
              <PermissionsTable grants={grants} agents={agents} />
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
