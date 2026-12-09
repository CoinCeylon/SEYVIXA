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
// Converted from stitch_project_scope_builder/procurement_workspace/code.html.
function StatCard({ label, value, caption, bar }: { label: string; value: string; caption: string; bar?: number }) {
  return (
    <article className="flex h-full flex-col gap-3 rounded-lg border border-border bg-white p-6">
      <header className="flex items-center">
        <span className="whitespace-nowrap font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
          {label}
        </span>
      </header>
      <div className="flex flex-col gap-1">
        <p className="whitespace-nowrap text-[28px] font-bold leading-[34px] tracking-[-0.02em] tabular-nums text-slate-900">
          {value}
        </p>
        <p className="text-[13px] tabular-nums text-slate-500">{caption}</p>
      </div>
      {bar !== undefined ? (
        <div
          role="progressbar"
          aria-valuenow={bar}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Simulated LKR budget reserved"
          className="mt-auto h-1.5 w-full overflow-hidden rounded-full bg-border"
        >
          <div className="h-full rounded-full bg-accent" style={{ width: `${bar}%` }} />
        </div>
      ) : null}
    </article>
  );
}

// Every figure comes from the stored procurement response. Nothing here is invented.
function WorkspaceStats({ detail }: { detail: ProcurementDetailResponse }) {
  const events = detail.decision_log ?? [];
  const denied = events.filter((e) => e.decision === 'DENY').length;
  const needApproval = events.filter(
    (e) => e.decision === 'APPROVAL_REQUIRED' || e.reason_code === 'APPROVAL_REQUIRED'
  ).length;
  const grants = (detail.permissions ?? []).filter((p) => !p.revoked_at);
  const agents = Array.from(new Set(grants.map((g) => g.agent_name)));
  const budget = detail.budget;
  const summary = 'total_budget_lkr' in budget ? budget : null;
  const total = Number(summary?.total_budget_lkr ?? detail.procurement.budget);
  const reserved = summary ? Number(summary.reserved_lkr) : null;
  const pct = summary && total > 0 ? Math.min(100, Math.round((Number(summary.reserved_lkr) / total) * 100)) : undefined;

  return (
    <section aria-label="Workspace key metrics" className="grid grid-cols-1 items-stretch gap-6 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label="LKR BUDGET"
        value={formatLkr(total)}
        caption={reserved === null ? 'Reservation figures not available yet' : `${formatLkr(reserved)} reserved`}
        bar={pct}
      />
      <StatCard
        label="QUOTES"
        value={String((detail.quotes ?? []).length)}
        caption="Collected for this request"
      />
      <StatCard
        label="DECISIONS"
        value={String(events.length)}
        caption={`${denied} denied, ${needApproval} need approval`}
      />
      <StatCard
        label="AGENT GRANTS"
        value={String(grants.length)}
        caption={agents.length ? agents.join(', ') : 'No active grants'}
      />
    </section>
  );
}

export function WorkspaceData({
  detail,
  source,
  section = 'all',
}: {
  detail: ProcurementDetailResponse;
  source: 'api' | 'mock';
  section?: 'all' | 'overview' | 'quotes' | 'activity';
}) {
  const events = detail.decision_log ?? [];
  const allowCount = events.filter((e) => e.decision === 'ALLOW').length;
  const denyCount = events.filter((e) => e.decision === 'DENY').length;
  const approvalCount = events.filter((e) => e.decision === 'APPROVAL_REQUIRED').length;
  const quotesCount = (detail.quotes ?? []).length;

  const requestSummaryStrip = (
    <section
      aria-label="Stored procurement"
      className="flex flex-col gap-4 rounded-lg border border-border bg-white p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Your purchase request</h2>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
              source === 'api'
                ? 'border-ok/30 bg-ok/10 text-ok'
                : 'border-warn/30 bg-warn/10 text-warn'
            }`}
          >
            {procurementSourceLabel(source)}
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {detail.procurement.id.slice(0, 8)}…
          </span>
        </div>
        <p className="text-sm text-slate-700">{detail.procurement.description}</p>
      </div>

      <dl className="flex shrink-0 flex-wrap items-center gap-6 border-t border-border pt-3 text-sm sm:border-t-0 sm:pt-0">
        <div>
          <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-500">Status</dt>
          <dd className="mt-0.5 text-[13px] font-medium text-slate-900">
            Status: {plainStatus(detail.procurement.status)}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-500">
            Budget (simulated LKR)
          </dt>
          <dd className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-slate-900">
            {formatLkr(detail.procurement.budget)}
          </dd>
        </div>
      </dl>
    </section>
  );

  const gatewayCard = (
    <article className="flex flex-col justify-between gap-6 rounded-lg border border-gateway-border bg-gateway-bg p-6 text-white lg:flex-row lg:items-center">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold text-white">Gateway</h2>
        <p className="text-[13px] text-gateway-muted">
          The gateway decides every protected action. Agents never hold credentials.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col gap-1 rounded border border-gateway-border px-3 py-2">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gateway-muted">ALLOW</span>
            </div>
            <span className="font-mono text-xl font-bold tabular-nums text-white">{allowCount}</span>
          </div>

          <div className="flex flex-col gap-1 rounded border border-gateway-border px-3 py-2">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-bad" aria-hidden="true" />
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gateway-muted">DENY</span>
            </div>
            <span className="font-mono text-xl font-bold tabular-nums text-white">{denyCount}</span>
          </div>

          <div className="flex flex-col gap-1 rounded border border-gateway-border px-3 py-2">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gateway-muted">
                APPROVAL_REQUIRED
              </span>
            </div>
            <span className="font-mono text-xl font-bold tabular-nums text-white">{approvalCount}</span>
          </div>
        </div>

        <Link
          href="/trust"
          className="inline-flex shrink-0 items-center justify-center rounded border border-gateway-border px-4 py-2 text-[13px] font-medium text-white transition-colors hover:border-gateway-muted"
        >
          Open Trust &amp; Approval Centre
        </Link>
      </div>
    </article>
  );

  if (section === 'overview') {
    return (
      <div className="space-y-6">
        <WorkspaceStats detail={detail} />
        {requestSummaryStrip}

        {/* Quick Section Cards so users can jump straight to the task they need */}
        <section aria-label="Workspace sections" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Link
            href="/workspace?section=quotes"
            className="group flex flex-col justify-between gap-3 rounded-lg border border-border bg-white p-5 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-500">Step 1 · Compare</span>
                <span className="rounded-full bg-accent-tint px-2 py-0.5 font-mono text-[11px] font-medium text-accent-deep">
                  {quotesCount} quotes
                </span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">Supplier Quotes</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Compare prices, delivery days, and QuoteShield verification side-by-side.
              </p>
            </div>
            <span className="text-xs font-medium text-accent-deep">Open Supplier Quotes →</span>
          </Link>

          <Link
            href="/workspace?section=activity"
            className="group flex flex-col justify-between gap-3 rounded-lg border border-border bg-white p-5 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-500">Step 2 · Monitor</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                  {events.length} events
                </span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">Agent Activity</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Inspect every gateway ALLOW and DENY decision made for your agents.
              </p>
            </div>
            <span className="text-xs font-medium text-accent-deep">Open Agent Activity →</span>
          </Link>

          <Link
            href="/workspace?section=ai"
            className="group flex flex-col justify-between gap-3 rounded-lg border border-border bg-white p-5 transition-colors hover:border-accent/50 hover:bg-slate-50/60"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-500">Step 3 · Verify</span>
                <span className="rounded-full bg-ok/10 px-2 py-0.5 font-mono text-[11px] font-medium text-ok">
                  AI Tools
                </span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900 group-hover:text-accent-deep">
                AI Discovery &amp; Intent
              </h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Confirm IntentGuard requirements, review SourceX discovery, and TrustRAG evidence.
              </p>
            </div>
            <span className="text-xs font-medium text-accent-deep">Open AI Discovery →</span>
          </Link>
        </section>

        {gatewayCard}
      </div>
    );
  }

  if (section === 'quotes') {
    return (
      <div className="space-y-6">
        {requestSummaryStrip}
        <section aria-label="Supplier Quotes">
          <QuoteTable
            quotes={detail.quotes as SupplierQuoteItem[]}
            procurementId={detail.procurement.id}
            isMockSource={source === 'mock'}
            quoteAuthenticity={detail.quote_authenticity}
            source={source}
          />
        </section>
      </div>
    );
  }

  if (section === 'activity') {
    return (
      <div className="space-y-6">
        {requestSummaryStrip}
        <section aria-label="Agent Activity Feed">
          <AgentFeed
            events={detail.decision_log}
            agents={procurementAgents(detail)}
            isMockSource={source === 'mock'}
          />
        </section>
        {gatewayCard}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* b) Four Stat Cards */}
      <WorkspaceStats detail={detail} />

      {/* Active Request Summary Strip */}
      {requestSummaryStrip}

      {/* c) Two-Column Section (7/5 Split): Supplier Quotes + Agent Activity Timeline */}
      <section aria-label="Quotes and agent activity" className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7" aria-label="Supplier Quotes">
          <QuoteTable
            quotes={detail.quotes as SupplierQuoteItem[]}
            procurementId={detail.procurement.id}
            isMockSource={source === 'mock'}
            quoteAuthenticity={detail.quote_authenticity}
            source={source}
          />
        </div>
        <div className="lg:col-span-5" aria-label="Agent Activity Feed">
          <AgentFeed
            events={detail.decision_log}
            agents={procurementAgents(detail)}
            isMockSource={source === 'mock'}
          />
        </div>
      </section>

      {/* d) Full-Width Dark Gateway Card (Stitch procurement_workspace) */}
      {gatewayCard}
    </div>
  );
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
  procurementId?: string;
  isMockSource?: boolean;
  quoteAuthenticity?: ReadonlyArray<QuoteShieldVerificationResult>;
  source?: 'api' | 'mock';
}

export { formatLkr };

export default function QuoteTable({
  quotes = defaultQuotes as SupplierQuoteItem[],
  procurementId,
  isMockSource = false,
  quoteAuthenticity,
  source = isMockSource ? 'mock' : 'api',
}: QuoteTableProps) {
  if (!quotes || quotes.length === 0) {
    return (
      <article className="flex h-full flex-col justify-center rounded-lg border border-border bg-white p-8 text-center">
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
        <h3 className="mt-3 text-sm font-semibold text-slate-900">No supplier quotes received yet</h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          When autonomous procurement agents search suppliers and solicit quotes, comparison proposals will appear here.
        </p>
      </article>
    );
  }

  const lowestId = lowestEligibleQuoteId(quotes);

  return (
    <article className="flex h-full flex-col justify-between gap-4 rounded-lg border border-border bg-white p-6">
      <div className="flex flex-col gap-4">
        {/* Stitch Card Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Supplier quote comparison</h2>
            {isMockSource && (
              <span className="rounded-full border border-border bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                Mock data
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-slate-500">
            {procurementId ? `REQ-${procurementId.slice(0, 8)}` : `${quotes.length} quotes`}
          </span>
        </header>

        {/* Single-DOM Responsive Table: stacked card rows below 640px (zero horizontal scroll at 375px), unchanged table on >= 640px */}
        <div
          role="region"
          aria-label="Supplier quote comparison"
          tabIndex={0}
          className="w-full sm:overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <table className="block w-full border-collapse text-left sm:table">
            <thead className="hidden sm:table-header-group">
              <tr className="border-b border-border">
                <th scope="col" className="py-3 pr-2 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
                  Supplier
                </th>
                <th scope="col" className="px-2 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
                  Price (LKR)
                </th>
                <th scope="col" className="px-2 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
                  Delivery
                </th>
                <th scope="col" className="px-2 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
                  QuoteShield Authenticity
                </th>
                <th scope="col" className="px-2 py-3 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
                  Eligibility
                </th>
                <th scope="col" className="w-8 py-3 pl-2">
                  <span className="sr-only">Inspect</span>
                </th>
              </tr>
            </thead>
            <tbody className="block space-y-3 sm:table-row-group sm:space-y-0 sm:divide-y sm:divide-border">
              {quotes.map((quote) => {
                const data = quote.quote_data || {};
                const supplierName = data.supplier_name || `Supplier ${quote.supplier_id.slice(-4)}`;
                const deliveryDays = data.delivery_days != null ? `${data.delivery_days} days` : 'Pending';
                const rawStatus = (data.eligibility_status || 'Pending').trim();
                const isEligible = rawStatus.toLowerCase() === 'eligible';
                const isPending = rawStatus.toLowerCase() === 'pending';
                const isNotEligible = !isEligible && !isPending;
                const authRecord = quoteAuthenticity?.find((q) => q.quote_id === quote.id) ?? null;
                const qsMeta = quoteShieldBadgeMeta(authRecord, source);

                return (
                  <tr
                    key={quote.id}
                    className={`block rounded-lg border border-border p-3.5 transition-colors duration-150 sm:table-row sm:rounded-none sm:border-0 sm:p-0 ${
                      isNotEligible
                        ? 'opacity-65 hover:bg-slate-50/50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    {/* Supplier */}
                    <td className="flex items-baseline justify-between gap-2 py-1 sm:table-cell sm:py-4 sm:pr-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 sm:hidden">Supplier</span>
                      <div className="min-w-0 text-right sm:text-left">
                        <div className="text-sm font-medium text-slate-900 break-words">{supplierName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {quote.supplier_id.slice(0, 8)}…
                        </div>
                      </div>
                    </td>

                    {/* Price (Simulated LKR) */}
                    <td className="flex items-center justify-between gap-2 py-1 font-mono text-[13px] font-medium tabular-nums text-slate-900 sm:table-cell sm:px-2 sm:py-4">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 sm:hidden">Price (LKR)</span>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:justify-start sm:gap-2">
                        <span>{formatLkr(data.total_lkr || quote.amount)}</span>
                        {quote.id === lowestId && (
                          <span className="rounded-full bg-accent-tint px-2 py-0.5 font-mono text-[11px] text-accent-deep">
                            Lowest eligible price
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Delivery */}
                    <td className="flex items-center justify-between gap-2 py-1 text-[13px] text-slate-500 whitespace-nowrap sm:table-cell sm:px-2 sm:py-4">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 sm:hidden">Delivery</span>
                      <span>{deliveryDays}</span>
                    </td>

                    {/* QuoteShield Authenticity Column (AQT4-AQT6) */}
                    <td className="flex items-center justify-between gap-2 py-1 sm:table-cell sm:px-2 sm:py-4">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 sm:hidden">QuoteShield</span>
                      <div className="space-y-1 text-right sm:text-left">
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

                    {/* Eligibility — Links to Screen 3 (/settlement) */}
                    <td className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-border/60 sm:mt-0 sm:border-0 sm:table-cell sm:px-2 sm:py-4">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 sm:hidden">Eligibility</span>
                      <Link
                        href="/settlement"
                        title="Open Settlement & Proof Centre (eligibility is simulated)"
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                          isEligible
                            ? 'bg-ok/10 text-ok hover:bg-ok/15'
                            : isPending
                            ? 'bg-warn/10 text-warn hover:bg-warn/15'
                            : 'bg-bad/10 text-bad hover:bg-bad/15'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            isEligible ? 'bg-ok' : isPending ? 'bg-warn' : 'bg-bad'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{rawStatus}</span>
                      </Link>
                    </td>

                    {/* Chevron Action */}
                    <td className="hidden py-4 pl-2 text-right sm:table-cell">
                      <Link
                        href="/settlement"
                        aria-label={`Inspect ${supplierName}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-700 transition-colors hover:bg-slate-100"
                      >
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m9 18 6-6-6-6" />
                        </svg>
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer note */}
      <p className="border-t border-border pt-3 text-xs text-slate-500">
        Simulated LKR quotes — not real money. Click an eligibility status to inspect the Settlement &amp; Proof Centre.
      </p>
    </article>
  );
}
