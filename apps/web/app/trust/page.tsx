import React from 'react';
import PermissionsTable from '../components/PermissionsTable';
import BudgetGauge from '../components/BudgetGauge';
import DecisionLog from '../components/DecisionLog';
import ApprovalPanel from '../components/ApprovalPanel';

export default function TrustPage() {
  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header */}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Trust &amp; Approval Centre
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Screen 2: Control delegated agent authority, inspect the gateway decision log, track budget reservations, and execute purchase approvals.
          </p>
        </div>

        {/* Screen 2 Component 1: Agent Permissions Table */}
        <section aria-label="Agent Permissions">
          <PermissionsTable />
        </section>

        {/* Screen 2 Component 2: Budget Gauge & Reservations */}
        <section aria-label="Budget Reservations">
          <BudgetGauge />
        </section>

        {/* Screen 2 Component 3: Gateway Decision Log */}
        <section aria-label="Policy Gateway Decision Log">
          <DecisionLog />
        </section>

        {/* Screen 2 Component 4: Purchase Approval Panel */}
        <section aria-label="Purchase Approval">
          <ApprovalPanel />
        </section>
      </div>
    </div>
  );
}
