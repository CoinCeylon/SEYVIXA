'use client';

import React from 'react';
import Link from 'next/link';
import defaultQuotes from '../../mocks/quotes.json';
import { formatLkr } from '../../lib/format';
import { lowestEligibleQuoteId, plainStatus } from '../../lib/quote-view';
import AgentFeed from './AgentFeed';
import { quoteShieldBadgeMeta } from './QuoteShieldPanel';
import type { QuoteShieldVerificationResult } from '@seyvixa/shared';
import { procurementAgents, procurementSourceLabel, type ProcurementDetailResponse } from '../../lib/api';

// DV5 D, Blueprint 4.3/13: one rendered view for live and explicitly labelled fallback data.
// UI step 2: request summary first, then quotes, then agent activity (collapsed).
export function WorkspaceData({ detail, source }: { detail: ProcurementDetailResponse; source: 'api' | 'mock' }) {
  const events = detail.decision_log ?? [];
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center gap-2">
      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium ${source === 'api' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
        {procurementSourceLabel(source)}
      </span>
      {source === 'mock' ? <span className="text-xs text-slate-600">Sample data: the gateway is not connected, so nothing here is stored.</span> : null}
    </div>
    <section aria-label="Stored procurement" className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-bold text-slate-900">Your purchase request</h2>
      <p className="mt-2 text-base text-slate-800">{detail.procurement.description}</p>
      <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">Status</dt>
          <dd className="mt-1 text-slate-900">Status: {plainStatus(detail.procurement.status)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">Budget (simulated LKR, not real money)</dt>
          <dd className="mt-1 font-semibold text-slate-900">{formatLkr(detail.procurement.budget)}</dd>
        </div>
      </dl>
    </section>
    <section aria-label="Supplier Quotes">
      <QuoteTable
        quotes={detail.quotes as SupplierQuoteItem[]}
        quoteAuthenticity={detail.quote_authenticity}
        source={source}
      />
    </section>
    <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between px-6 py-3 text-sm font-semibold text-slate-900">
        <span>Agent activity ({events.length} {events.length === 1 ? 'event' : 'events'})</span>
        <span className="text-xs font-normal text-slate-600">Click to show what the agents did</span>
      </summary>
      <section aria-label="Agent Activity Feed" className="border-t border-slate-200 p-4"><AgentFeed events={detail.decision_log} agents={procurementAgents(detail)} /></section>
    </details>
  </div>;
}

export interface QuoteData {
  supplier_id?: string;
  supplier_name?: string;
  item?: string;
  quantity?: number;
  unit_price_lkr?: string;
  total_lkr?: string;
  delivery_days?: number;
  eligibility_status?: string;
  notes?: string;
  [key: string]: unknown;
}

export interface SupplierQuoteItem {
  id: string;
  procurement_id: string;
  supplier_id: string;
  amount: string;
  quote_data: QuoteData;
}

interface QuoteTableProps {
  quotes?: SupplierQuoteItem[];
  quoteAuthenticity?: ReadonlyArray<QuoteShieldVerificationResult>;
  source?: 'api' | 'mock';
}

export { formatLkr };

export default function QuoteTable({
  quotes = defaultQuotes as SupplierQuoteItem[],
  quoteAuthenticity,
  source = 'mock',
}: QuoteTableProps) {
  if (!quotes || quotes.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
          <svg
            className="h-6 w-6"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        </div>
        <h3 className="mt-3 text-base font-semibold text-slate-900">No supplier quotes received yet</h3>
        <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
          When autonomous procurement agents search suppliers and solicit quotes, comparison proposals will appear here.
        </p>
      </div>
    );
  }

  const lowestId = lowestEligibleQuoteId(quotes);
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-slate-50/60 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            Supplier Quote Comparison
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 border border-indigo-100">
              {quotes.length} Quotes
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Compare prices, delivery times and eligibility. Eligibility here is simulated, not a verified proof.
          </p>
        </div>

        {/* Currency boundary disclaimer badge */}
        <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 text-xs text-amber-800 border border-amber-200 font-medium">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          <span>Simulated LKR quotes — not real money</span>
        </div>
      </div>

      {/* Table */}
      <div
        role="region"
        aria-label="Supplier quote comparison"
        tabIndex={0}
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th scope="col" className="px-6 py-3.5">
                Supplier
              </th>
              <th scope="col" className="px-6 py-3.5">
                Price (Simulated LKR)
              </th>
              <th scope="col" className="px-6 py-3.5">
                Delivery
              </th>
              <th scope="col" className="px-6 py-3.5">
                QuoteShield Authenticity
              </th>
              <th scope="col" className="px-6 py-3.5">
                Eligibility Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {quotes.map((quote) => {
              const data = quote.quote_data || {};
              const supplierName = data.supplier_name || `Supplier ${quote.supplier_id.slice(-4)}`;
              const deliveryDays = data.delivery_days != null ? `${data.delivery_days} days` : 'Pending';
              const rawStatus = (data.eligibility_status || 'Pending').trim();
              const isEligible = rawStatus.toLowerCase() === 'eligible';
              const isPending = rawStatus.toLowerCase() === 'pending';
              const authRecord = quoteAuthenticity?.find((q) => q.quote_id === quote.id) ?? null;
              const qsMeta = quoteShieldBadgeMeta(authRecord, source);

              return (
                <tr key={quote.id} className={`transition-colors ${quote.id === lowestId ? 'bg-emerald-50/60' : 'hover:bg-slate-50/75'}`}>
                  {/* Supplier Column */}
                  <td className="px-6 py-4">
                    <div className="font-semibold text-slate-900">{supplierName}</div>
                    {quote.id === lowestId && (
                      <span className="mt-1 inline-flex rounded-full border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">Lowest eligible price</span>
                    )}
                    <div className="text-xs text-slate-600 font-mono">
                      ID: {quote.supplier_id.slice(0, 8)}...
                    </div>
                    {data.notes && (
                      <p className="mt-1 text-xs text-slate-500 max-w-sm truncate" title={String(data.notes)}>
                        {String(data.notes)}
                      </p>
                    )}
                  </td>

                  {/* Price (LKR) Column — Strictly NO ADA */}
                  <td className="px-6 py-4">
                    <div className="font-bold text-slate-900">
                      {formatLkr(data.total_lkr || quote.amount)}
                    </div>
                    {data.unit_price_lkr && (
                      <div className="text-xs text-slate-500">
                        {formatLkr(data.unit_price_lkr)} / unit
                      </div>
                    )}
                  </td>

                  {/* Delivery Column */}
                  <td className="px-6 py-4 text-slate-700">
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      ⏱ {deliveryDays}
                    </span>
                  </td>

                  {/* QuoteShield Authenticity Column (AQT4-AQT6) */}
                  <td className="px-6 py-4">
                    <div className="space-y-1">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${qsMeta.className}`}
                        title={qsMeta.detail}
                      >
                        {qsMeta.label}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {authRecord
                          ? `rev #${authRecord.revision_number} · Risk: ${authRecord.risk_level}`
                          : source === 'mock'
                            ? 'Gateway offline'
                            : 'No server check'}
                      </div>
                    </div>
                  </td>

                  {/* Eligibility Status Column — Links to Screen 3 (/settlement) */}
                  <td className="px-6 py-4">
                    <Link
                      href="/settlement"
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors border ${
                        isEligible
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : isPending
                            ? 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                      }`}
                      title="Click to view Midnight proof details on Settlement & Proof Centre (Screen 3)"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isEligible ? 'bg-emerald-500' : isPending ? 'bg-slate-500' : 'bg-rose-500'
                        }`}
                      />
                      <span>{rawStatus}</span>
                      <span className="text-[10px] opacity-75">→</span>
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer Info */}
      <div className="border-t border-slate-100 bg-slate-50/50 px-6 py-3 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>
          Click an eligibility status to open the Settlement &amp; Proof Centre. This highlight only marks the lowest price among quotes marked Eligible. It is not a decision: the gateway checks and you approve.
        </span>
      </div>
    </div>
  );
}
