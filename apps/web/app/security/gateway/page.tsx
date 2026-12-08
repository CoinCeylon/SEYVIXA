'use client';

import React from 'react';
import BudgetGauge from '../../components/BudgetGauge';
import DecisionLog from '../../components/DecisionLog';
import GatewayNotice from '../../components/GatewayNotice';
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

export default function PolicyGatewayPage() {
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

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Policy Gateway"
          subtitle="Independent server-side policy enforcement, BudgetGuard atomic reservations, and deterministic allow/deny decisions."
          breadcrumbs={[{ label: 'Trust & Security' }, { label: 'Policy Gateway' }]}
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
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <DecisionLog decisions={detail.decision_log} agents={agents} />
            </div>
            <div className="lg:col-span-5">
              <BudgetGauge budget={detail.budget} agents={agents} />
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}
