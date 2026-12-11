'use client';

import React from 'react';
import AgentFeed from '../../components/AgentFeed';
import SecurityNotificationCenter from '../../components/SecurityNotificationCenter';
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

export default function SecurityEventsPage() {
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
          title="Security Events"
          subtitle="Live policy-evaluated agent event feed for the active procurement."
          breadcrumbs={[{ label: 'Trust & Security' }, { label: 'Security Events' }]}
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
          <div className="space-y-6">
            <SecurityNotificationCenter
              events={detail.decision_log.map((ev) => ({
                id: ev.id,
                decision: ev.decision,
                reason_code: ev.reason_code,
                action_type: ev.action,
                created_at: ev.created_at,
                ...(ev.resource ? { safe_target: ev.resource } : {}),
              }))}
            />
            <AgentFeed
              events={detail.decision_log}
              agents={agents}
              isMockSource={source !== 'api'}
            />
          </div>
        ) : null}
      </div>
    </main>
  );
}
