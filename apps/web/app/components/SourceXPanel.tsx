'use client';

import React, { useId, useState } from 'react';
import type {
  SourceXCandidate,
  SourceXSearchRun,
  SourceXSourceMode,
  SupplierLifecycleStage,
} from '@seyvixa/shared';
import type { ProcurementDetailResponse } from '../../lib/api';
import { postSourceXDiscover } from '../../lib/dv3-flows';

interface SourceXPanelProps {
  detail: ProcurementDetailResponse;
  source: 'api' | 'mock';
  onDiscoveryComplete?: () => void;
}

const LIFECYCLE_LABELS: Record<SupplierLifecycleStage, { label: string; tone: string }> = {
  DISCOVERED: { label: 'Discovered', tone: 'border-slate-300 bg-slate-100 text-slate-800' },
  CONTACT_AVAILABLE: { label: 'Contact Available', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  VERIFICATION_PENDING: { label: 'Verification Pending', tone: 'border-amber-300 bg-amber-50 text-amber-900' },
  CREDENTIAL_VERIFIED: { label: 'Credential Verified', tone: 'border-indigo-300 bg-indigo-50 text-indigo-900' },
  QUOTATION_RECEIVED: { label: 'Quotation Received', tone: 'border-violet-300 bg-violet-50 text-violet-900' },
  APPROVED_FOR_SETTLEMENT: { label: 'Approved for Settlement', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
};

const SOURCE_MODE_BADGE: Record<SourceXSourceMode, { label: string; tone: string }> = {
  serper_live: { label: 'Live Search (Serper)', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  serper_cached: { label: 'Cached Search Result', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  synthetic_fixture: { label: 'Synthetic Benchmark Fixture', tone: 'border-amber-300 bg-amber-50 text-amber-900' },
  unavailable: { label: 'Live Provider Unavailable', tone: 'border-rose-300 bg-rose-50 text-rose-900' },
};

function availabilityLabel(status: SourceXCandidate['availability_status']): string {
  switch (status) {
    case 'in_stock':
      return 'In Stock';
    case 'made_to_order':
      return 'Made to Order';
    case 'out_of_stock':
      return 'Out of Stock';
    default:
      return 'Unstated';
  }
}

export default function SourceXPanel({ detail, source, onDiscoveryComplete }: SourceXPanelProps) {
  const formHeadingId = useId();
  const tableCaptionId = useId();
  const budgetHelpId = useId();

  const inferredQty = /\b(?:buy|order|need|procure)\s+(\d+)\b/i.exec(detail.procurement.description)?.[1] ?? '100';
  const [productName, setProductName] = useState(detail.procurement.description.slice(0, 120));
  const [quantity, setQuantity] = useState(inferredQty);
  const [location, setLocation] = useState('Colombo, Sri Lanka');
  const [category, setCategory] = useState('Hospitality & Commercial Supplies');
  const [deliveryReqs, setDeliveryReqs] = useState('Delivery within 7 business days');
  const [budgetRange, setBudgetRange] = useState(`Up to LKR ${detail.procurement.budget}`);

  const [isSearching, setIsSearching] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [runs, setRuns] = useState<SourceXSearchRun[]>(detail.sourcex_history ?? []);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(detail.sourcex_history?.[0]?.id ?? null);

  const history = runs.length > 0 ? runs : (detail.sourcex_history ?? []);
  const activeRun = history.find((r) => r.id === selectedRunId) ?? history[0] ?? null;
  const candidates = activeRun?.candidates ?? [];
  const modeMeta = activeRun ? SOURCE_MODE_BADGE[activeRun.source_mode] : null;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (source !== 'api') {
      setErrorMessage('Live SourceX discovery is disabled in offline mock preview. Connect to the live gateway and sign in as owner.');
      return;
    }
    setIsSearching(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const parsedQty = Number.parseInt(quantity, 10);
      const result = await postSourceXDiscover(detail.procurement.id, {
        product_name: productName.trim() || undefined,
        quantity: Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : undefined,
        location: location.trim() || undefined,
        category: category.trim() || undefined,
        delivery_requirements: deliveryReqs.trim() || undefined,
        budget_range_lkr: budgetRange.trim() || undefined,
      });
      setRuns(result.history);
      setSelectedRunId(result.run.id);
      if (result.run.status === 'FAILED') {
        setErrorMessage(result.run.failure_detail ?? result.run.failure_reason ?? 'Live supplier discovery failed.');
      } else {
        setStatusMessage(
          `SourceX completed (${SOURCE_MODE_BADGE[result.run.source_mode].label}): ${result.run.candidates.length} supplier candidate(s) found from ${result.run.metrics.sources_retrieved} source(s).`,
        );
      }
      onDiscoveryComplete?.();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to execute live SourceX discovery.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <section
      aria-labelledby={formHeadingId}
      className="rounded-xl border border-sky-200 bg-white p-6 shadow-sm space-y-6"
    >
      {/* Header & Provenance Mode Badge */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id={formHeadingId} className="text-lg font-semibold text-slate-900">
            SourceX AI — Live Sri Lankan Supplier Intelligence
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Gateway-routed public supplier discovery with DNS-pinned HTTPS validation, SSRF defense, duplicate detection, and claim provenance. Discovered suppliers are never automatically verified or approved for settlement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {source === 'mock' ? (
            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
              Synthetic Benchmark Fixture / Offline Preview
            </span>
          ) : modeMeta ? (
            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${modeMeta.tone}`}>
              {modeMeta.label}
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              Ready for Live Search
            </span>
          )}
        </div>
      </div>

      {/* Procurement-Specific Search Form (Native <search> + <fieldset>/<legend>) */}
      <search>
        <form
          onSubmit={handleSubmit}
          aria-labelledby={formHeadingId}
          className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4"
        >
          <fieldset className="space-y-3">
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-700">
              Procurement-Specific Supplier Research Parameters
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="sx-product-name" className="text-xs font-medium text-slate-700">
                  Product or service name
                </label>
                <input
                  id="sx-product-name"
                  name="product_name"
                  type="search"
                  enterKeyHint="search"
                  required
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="sx-quantity" className="text-xs font-medium text-slate-700">
                  Required quantity
                </label>
                <input
                  id="sx-quantity"
                  name="quantity"
                  type="text"
                  inputMode="numeric"
                  pattern="\d+"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="sx-location" className="text-xs font-medium text-slate-700">
                  Location (Sri Lanka)
                </label>
                <input
                  id="sx-location"
                  name="location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="sx-category" className="text-xs font-medium text-slate-700">
                  Supplier category
                </label>
                <input
                  id="sx-category"
                  name="category"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="sx-delivery" className="text-xs font-medium text-slate-700">
                  Delivery requirements
                </label>
                <input
                  id="sx-delivery"
                  name="delivery_requirements"
                  type="text"
                  value={deliveryReqs}
                  onChange={(e) => setDeliveryReqs(e.target.value)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="sx-budget" className="text-xs font-medium text-slate-700">
                  Internal budget comparison range
                </label>
                <input
                  id="sx-budget"
                  name="budget_range_lkr"
                  type="text"
                  aria-describedby={budgetHelpId}
                  value={budgetRange}
                  onChange={(e) => setBudgetRange(e.target.value)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
                />
                <span id={budgetHelpId} className="text-[11px] text-slate-500">
                  Used only locally after search — private budgets are stripped and never sent to external search engines.
                </span>
              </div>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-600">
              Routed via Policy Gateway (<code className="rounded bg-slate-200 px-1">resource:sourcex/search</code> &amp;{' '}
              <code className="rounded bg-slate-200 px-1">resource:sourcex/fetch</code>) with single-use tickets.
            </p>
            <button
              type="submit"
              disabled={isSearching || source !== 'api'}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-on shadow-sm hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSearching ? 'Searching Public Suppliers…' : 'Run Live SourceX Discovery'}
            </button>
          </div>
        </form>
      </search>

      {/* Search Progress (<progress>, avoiding live-region spam during loading) */}
      {isSearching && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-sky-900">
            <span>Querying Sri Lankan public suppliers through Policy Gateway…</span>
            <span>DNS-pinned HTTPS + SSRF checks active</span>
          </div>
          <progress aria-label="SourceX supplier discovery in progress" className="h-2 w-full accent-sky-700" />
        </div>
      )}

      {/* Result Announcement */}
      {statusMessage && (
        <div role="status" aria-live="polite" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          {statusMessage}
        </div>
      )}

      {/* Failed Search Explanation */}
      {(errorMessage || (activeRun && activeRun.status === 'FAILED')) && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 space-y-1.5">
          <p className="font-semibold">
            Search Failed{activeRun?.failure_reason ? ` (${activeRun.failure_reason})` : ''}
          </p>
          <p>{errorMessage ?? activeRun?.failure_detail ?? 'Live supplier discovery could not complete.'}</p>
          {activeRun && activeRun.denied_operations.length > 0 && (
            <ul className="list-disc pl-4 text-[11px] text-rose-800">
              {activeRun.denied_operations.slice(0, 5).map((op, idx) => (
                <li key={`${op.operation}-${idx}`}>
                  <strong>{op.operation}</strong> ({op.reason_code}): {op.target}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Discovered Supplier Cards */}
      {candidates.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Discovered Supplier Cards ({candidates.length})
            </h3>
            {activeRun && (
              <p className="text-[11px] text-slate-500">
                Queries: {activeRun.metrics.queries_used} · Sources: {activeRun.metrics.sources_retrieved} · Duplicates merged:{' '}
                {activeRun.metrics.duplicates_merged} · Latency: {activeRun.metrics.latency_ms} ms
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {candidates.map((cand) => {
              const stageMeta = LIFECYCLE_LABELS[cand.lifecycle_stage];
              const primaryUrl = cand.source_urls[0] ?? '';
              const safeUrl = primaryUrl.startsWith('https://') ? primaryUrl : null;
              const cleanText = (v: string) =>
                v
                  .replace(/&amp;/gi, '&')
                  .replace(/&#0?39;|&#8217;|&rsquo;|&apos;/gi, "'")
                  .replace(/&#8216;|&lsquo;/gi, "'")
                  .replace(/&#8211;|&ndash;/gi, '–')
                  .replace(/&#8212;|&mdash;/gi, '—')
                  .replace(/&quot;/gi, '"')
                  .replace(/&nbsp;/gi, ' ')
                  .replace(/\bSkip to content\b/gi, '')
                  .replace(/\s{2,}/g, ' ')
                  .trim();
              const cleanDescription = cand.product_description ? cleanText(cand.product_description) : '';
              const formattedRetrieved = (() => {
                const d = new Date(cand.retrieved_at);
                if (Number.isNaN(d.getTime())) return cand.retrieved_at;
                return d.toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                  timeZone: 'UTC',
                }) + ' UTC';
              })();
              const verificationLabel =
                cand.eligibility_status === 'unknown'
                  ? 'Unverified'
                  : cand.eligibility_status.charAt(0).toUpperCase() + cand.eligibility_status.slice(1);
              return (
                <article
                  key={cand.candidate_id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(17,17,24,0.04)] space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">{cleanText(cand.supplier_name)}</h4>
                      <p className="text-xs text-slate-500">{cleanText(cand.product_name)}</p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] shrink-0">
                      <span className="font-medium text-slate-600">{stageMeta.label}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          cand.freshness === 'live'
                            ? 'text-emerald-700'
                            : cand.freshness === 'cached'
                              ? 'text-slate-600'
                              : 'text-amber-700'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            cand.freshness === 'live'
                              ? 'bg-emerald-500'
                              : cand.freshness === 'cached'
                                ? 'bg-slate-400'
                                : 'bg-amber-500'
                          }`}
                          aria-hidden="true"
                        />
                        {cand.freshness === 'live'
                          ? 'Live Result'
                          : cand.freshness === 'cached'
                            ? 'Cached Result'
                            : 'Synthetic Fixture'}
                      </span>
                    </div>
                  </div>

                  {cleanDescription && (
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{cleanDescription}</p>
                  )}

                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-[11px] text-slate-500">Advertised Price</dt>
                      <dd className="font-semibold text-slate-900">
                        {cand.advertised_unit_price
                          ? `${cand.currency ?? 'LKR'} ${cand.advertised_unit_price} / unit`
                          : 'Not advertised'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Quotation Status</dt>
                      <dd className="font-medium text-amber-800">
                        {cand.classification.confirmed_quotation ? 'Confirmed Quotation' : 'Advertised — Unconfirmed'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Location &amp; Availability</dt>
                      <dd className="text-slate-800">
                        {cand.location ?? 'Sri Lanka (unspecified)'} · {availabilityLabel(cand.availability_status)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-slate-500">Public Contact</dt>
                      <dd className="text-slate-800 break-words">{cand.public_contact ?? 'Not publicly listed'}</dd>
                    </div>
                  </dl>

                  {/* Flags: Duplicates, Prompt Injection, Conflicts */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600">
                      Eligibility: <strong className="font-medium text-slate-800">{verificationLabel}</strong>
                    </span>
                    {cand.duplicate_sources_merged > 0 && (
                      <span className="rounded-md border border-brand/20 bg-brand-tint px-2 py-0.5 text-brand-text">
                        {cand.duplicate_sources_merged} duplicate listing(s) merged
                      </span>
                    )}
                    {cand.injection_signal_detected && (
                      <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium text-rose-800">
                        Prompt-Injection Quarantined
                      </span>
                    )}
                  </div>

                  {cand.conflicts.length > 0 && (
                    <ul className="list-disc pl-4 text-[11px] text-amber-900">
                      {cand.conflicts.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  )}

                  {/* Source Evidence & Claim Provenance */}
                  <div className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-brand-text hover:underline truncate max-w-[260px]"
                          title={safeUrl}
                        >
                          {safeUrl.replace(/^https?:\/\/(www\.)?/, '')}
                        </a>
                      ) : (
                        <span>No verified HTTPS source URL</span>
                      )}
                      <span className="text-slate-400">{formattedRetrieved}</span>
                    </div>
                    {cand.evidence_claims.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer font-medium text-slate-700">
                          View claim provenance ({cand.evidence_claims.length} verified source citations)
                        </summary>
                        <ul className="mt-1.5 space-y-1 pl-3 text-[11px] text-slate-600">
                          {cand.evidence_claims.slice(0, 8).map((claim, ci) => (
                            <li key={`${claim.field}-${ci}`}>
                              <strong>{claim.field}:</strong> {claim.value}{' '}
                              <span className="text-slate-500">({claim.retrieved_at})</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Supplier Comparison Table (Responsive, Keyboard-Scrollable Region) */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Supplier Comparison Matrix</h3>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableCaptionId}
              className="overflow-x-auto rounded-lg border border-slate-200 bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <caption id={tableCaptionId} className="sr-only">
                  SourceX discovered supplier comparison with advertised prices, availability, contact details, lifecycle stage, and source provenance
                </caption>
                <thead className="bg-slate-50">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Supplier</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Advertised Price</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Est. Total</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Availability &amp; Delivery</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Lifecycle Stage</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Quotation &amp; Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidates.map((cand) => (
                    <tr key={`cmp-${cand.candidate_id}`}>
                      <th scope="row" className="px-3 py-2 text-left font-semibold text-slate-900">
                        {cand.supplier_name}
                      </th>
                      <td className="px-3 py-2 text-slate-800">
                        {cand.advertised_unit_price
                          ? `${cand.currency ?? 'LKR'} ${cand.advertised_unit_price}`
                          : 'Unstated'}
                      </td>
                      <td className="px-3 py-2 text-slate-800">
                        {cand.estimated_total_lkr ? `LKR ${cand.estimated_total_lkr}` : 'Manual check'}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {availabilityLabel(cand.availability_status)} ·{' '}
                        {cand.delivery_days !== null ? `${cand.delivery_days}d` : 'Unstated'}
                      </td>
                      <td className="px-3 py-2 text-slate-800">{LIFECYCLE_LABELS[cand.lifecycle_stage].label}</td>
                      <td className="px-3 py-2 text-slate-700">
                        {cand.classification.confirmed_quotation ? 'Confirmed' : 'Advertised — Unconfirmed'} · Eligibility:{' '}
                        <strong>{cand.eligibility_status}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Search History */}
      <div className="space-y-2 border-t border-slate-200 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
          Owner-Scoped Search History ({history.length})
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-slate-500">
            No SourceX search runs recorded for procurement {detail.procurement.id.slice(0, 8)} yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {history.map((run) => {
              const badge = SOURCE_MODE_BADGE[run.source_mode];
              const isSelected = activeRun?.id === run.id;
              return (
                <li
                  key={run.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    isSelected ? 'border-sky-300 bg-sky-50/70' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-0.5">
                    <p className="font-medium text-slate-900">
                      {run.created_at} · <strong>{run.status}</strong> ({run.candidates.length} candidate(s))
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {run.queries_executed.length > 0
                        ? `Queries: ${run.queries_executed.join(' | ')}`
                        : run.failure_reason ?? 'No queries executed'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.tone}`}>
                      {badge.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedRunId(run.id)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {isSelected ? 'Viewing' : 'Inspect'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
