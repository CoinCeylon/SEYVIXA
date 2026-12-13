'use client';

import React, { useMemo, useState } from 'react';
import GatewayNotice from '../../components/GatewayNotice';
import IntentGuardPanel from '../../components/IntentGuardPanel';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import DataTable from '../../components/ui/DataTable';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import {
  ModuleStatusPill,
  NoProcurementState,
  SkeletonLoader,
} from '../../components/ui/Primitives';
import { summarizeIntentGuardForUi } from '../../../lib/ai-panels';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';

function detectLanguageDeterministic(text: string): 'Tamil (தமிழ்)' | 'Sinhala (සිංහල)' | 'English' {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'Tamil (தமிழ்)';
  if (/[\u0D80-\u0DFF]/.test(text)) return 'Sinhala (සිංහල)';
  return 'English';
}

export default function IntentGuardModulePage() {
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

  const [draftInput, setDraftInput] = useState(
    '100 eco hotel guest kits within 5 days, budget LKR 120000',
  );

  const draftAnalysis = useMemo(() => {
    const lang = detectLanguageDeterministic(draftInput);
    const qtyMatch = /\b(\d{1,5})\b/.exec(draftInput);
    const budgetMatch = /(?:LKR|Rs\.?|ரூ\.?|රු\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i.exec(draftInput);
    const daysMatch = /(\d{1,2})\s*(?:days?|நாட்கள்|දින)/i.exec(draftInput);
    return {
      lang,
      quantity: qtyMatch ? Number(qtyMatch[1]) : null,
      budget: budgetMatch ? budgetMatch[1] : null,
      deliveryDays: daysMatch ? Number(daysMatch[1]) : null,
    };
  }, [draftInput]);

  const activeSummary = useMemo(
    () => (detail ? summarizeIntentGuardForUi(detail, source === 'api' ? 'api' : 'mock') : null),
    [detail, source],
  );

  const complianceRows = useMemo(() => {
    if (!detail || !activeSummary) return [];
    const maxBudget = Number(detail.procurement.budget);
    return detail.quotes.map((q) => {
      const amount = Number(q.amount);
      const withinBudget = Number.isFinite(maxBudget) && Number.isFinite(amount) && amount <= maxBudget;
      return {
        id: q.id,
        supplier_id: q.supplier_id,
        amount: q.amount,
        withinBudget,
      };
    });
  }, [detail, activeSummary]);

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Request check"
          productSubtitle="IntentGuard AI"
          subtitle="Check procurement requests in English, Tamil, or Sinhala against quantity, deadline, and simulated LKR budget limits."
          breadcrumbs={[
            { label: 'Advanced / Evidence', href: '/ai' },
            { label: 'Request check' },
          ]}
          badge={
            <DataProvenanceBadge
              state="DETERMINISTIC FALLBACK"
              reason="Client-side deterministic parser (no live LLM endpoint)"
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

        {/* Structured Form-and-Analysis Split Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="lg:col-span-6 rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Multilingual Requirement Analyzer (EN / தமிழ் / සිංහල)
              </h2>
              <DataProvenanceBadge state="DETERMINISTIC FALLBACK" />
            </div>
            <div className="space-y-2">
              <label htmlFor="ig-multilingual-input" className="block text-xs font-medium text-foreground">
                Enter procurement requirement in English, Tamil, or Sinhala
              </label>
              <textarea
                id="ig-multilingual-input"
                rows={4}
                value={draftInput}
                onChange={(e) => setDraftInput(e.target.value)}
                className="w-full rounded-md border border-border bg-background p-3 text-sm text-foreground"
              />
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setDraftInput('100 eco hotel guest kits within 5 days, budget LKR 120000')}
                  className="rounded border border-border bg-muted px-2 py-1 text-foreground hover:border-brand"
                >
                  EN Sample
                </button>
                <button
                  type="button"
                  onClick={() => setDraftInput('5 நாட்கள் உள்ளே 100 சுற்றுச்சூழல் விருந்தினர் தொகுப்புகள் தேவை, பட்ஜெட் ரூ. 120000')}
                  className="rounded border border-border bg-muted px-2 py-1 text-foreground hover:border-brand"
                >
                  தமிழ் Sample
                </button>
                <button
                  type="button"
                  onClick={() => setDraftInput('දින 5 ක් ඇතුළත පරිසර හිතකාමී අමුත්තන්ගේ කට්ටල 100 ක් අවශ්‍යයි, අයවැය රු. 120000')}
                  className="rounded border border-border bg-muted px-2 py-1 text-foreground hover:border-brand"
                >
                  සිංහල Sample
                </button>
              </div>
            </div>
          </section>

          <section className="lg:col-span-6 rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Parsed Requirement Constraints</h2>
              <DataProvenanceBadge state="DETERMINISTIC FALLBACK" />
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-border bg-muted p-3">
                <dt className="text-[11px] text-muted-foreground">Detected Language</dt>
                <dd className="mt-1 font-semibold text-foreground">{draftAnalysis.lang}</dd>
              </div>
              <div className="rounded-lg border border-border bg-muted p-3">
                <dt className="text-[11px] text-muted-foreground">Extracted Quantity</dt>
                <dd className="mt-1 font-semibold tabular-nums text-foreground">
                  {draftAnalysis.quantity !== null ? `${draftAnalysis.quantity} units` : 'Not detected'}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-muted p-3">
                <dt className="text-[11px] text-muted-foreground">Max Simulated Budget</dt>
                <dd className="mt-1 font-semibold tabular-nums text-foreground">
                  {draftAnalysis.budget ? `LKR ${draftAnalysis.budget}` : 'Not detected'}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-muted p-3">
                <dt className="text-[11px] text-muted-foreground">Delivery Deadline</dt>
                <dd className="mt-1 font-semibold tabular-nums text-foreground">
                  {draftAnalysis.deliveryDays !== null ? `${draftAnalysis.deliveryDays} days` : 'Not detected'}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <SkeletonLoader rows={2} />
        ) : detail ? (
          <>
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Per-Requirement Compliance Against Active Procurement Quotations
                </h2>
                <DataProvenanceBadge state="DETERMINISTIC FALLBACK" />
              </div>
              <DataTable
                caption="Quotation compliance against owner procurement budget"
                rows={complianceRows}
                rowKey={(r) => r.id}
                searchText={(r) => `${r.id} ${r.supplier_id} ${r.amount}`}
                columns={[
                  {
                    key: 'quote',
                    header: 'Quotation ID',
                    render: (r) => <span className="font-mono">{r.id.slice(0, 12)}…</span>,
                  },
                  {
                    key: 'amount',
                    header: 'Quoted Amount (LKR)',
                    sortable: true,
                    sortValue: (r) => Number(r.amount),
                    render: (r) => <span className="font-mono tabular-nums">LKR {r.amount}</span>,
                  },
                  {
                    key: 'budget',
                    header: 'Budget Constraint',
                    render: (r) => (
                      <ModuleStatusPill
                        label={r.withinBudget ? 'PASS (Within Budget)' : 'FAIL (Exceeds Budget)'}
                        tone={r.withinBudget ? 'success' : 'danger'}
                      />
                    ),
                  },
                ]}
              />
            </section>

            <IntentGuardPanel detail={detail} source={source === 'api' ? 'api' : 'mock'} />
          </>
        ) : null}
      </div>
    </main>
  );
}
