'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { ProcurementDetailResponse } from '../../lib/api';
import { resolveProcurementSourceXResearch, summarizeIntentGuardForUi } from '../../lib/ai-panels';

interface IntentGuardPanelProps {
  detail: ProcurementDetailResponse;
  source: 'api' | 'mock';
}

export default function IntentGuardPanel({ detail, source }: IntentGuardPanelProps) {
  const storageKey = `seyvixa-intent-confirmed-${detail.procurement.id}`;
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    try {
      setConfirmed(window.sessionStorage.getItem(storageKey) === 'true');
    } catch {
      setConfirmed(false);
    }
  }, [storageKey]);

  const handleToggleConfirm = (next: boolean) => {
    setConfirmed(next);
    try {
      window.sessionStorage.setItem(storageKey, String(next));
    } catch {
      // Ignore storage errors in restricted browsing contexts
    }
  };

  const summary = useMemo(() => summarizeIntentGuardForUi(detail, source), [detail, source]);
  const sourcexResearch = useMemo(() => resolveProcurementSourceXResearch(detail), [detail]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            IntentGuard AI &amp; TrustRAG Evidence Summary
          </h2>
          <p className="text-xs text-slate-500">
            Structured owner requirements and permission-aware evidence summary. AI never decides permissions or approves purchases.
          </p>
        </div>
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
            source === 'api'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          {source === 'api' ? 'Live Gateway Evidence' : 'Mock Fixture Preview'}
        </span>
      </div>

      {/* Extracted Owner Requirements */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Detected Language</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{summary.lang}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Required Quantity</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{summary.qty} units</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Max Simulated Budget</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">LKR {summary.maxBudget}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Delivery Deadline</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {summary.deadlineDays !== null ? `${summary.deadlineDays} days` : 'Not specified'}
          </p>
        </div>
      </div>

      {/* Owner Confirmation Checkbox */}
      <div className="flex items-start gap-2.5 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3">
        <input
          id="intentguard-confirm-req"
          type="checkbox"
          checked={confirmed}
          onChange={(e) => handleToggleConfirm(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />
        <label htmlFor="intentguard-confirm-req" className="text-xs text-slate-700">
          <span className="font-semibold text-slate-900">Owner confirms extracted constraints</span>{' '}
          (hard limits: quantity, simulated LKR budget, verified supplier eligibility). Confirming constraints does not grant payment authority.
        </label>
      </div>

      {/* TrustRAG Retrieval & Missing-Info Indicators */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Permission-Aware Retrieval Trace
          </h3>
          <ul className="space-y-1 text-xs text-slate-600">
            <li>Stored quote evidence items: <strong className="text-slate-900">{summary.quotesCount}</strong></li>
            <li>Gateway ALLOW events: <strong className="text-emerald-700">{summary.allowCount}</strong></li>
            <li>Gateway DENY blocks (excluded from LLM context): <strong className="text-rose-700">{summary.deniedCount}</strong></li>
            <li>Owner constraint status: <strong className="text-slate-900">{confirmed ? 'Confirmed by owner' : 'Awaiting owner confirmation'}</strong></li>
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 p-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Missing-Information &amp; Safety Indicators
          </h3>
          {summary.missingIndicators.length === 0 ? (
            <p className="text-xs text-emerald-700">
              All core requirement fields and authorised supplier quotes are present for IntentGuard validation.
            </p>
          ) : (
            <ul className="list-disc pl-4 space-y-1 text-xs text-amber-800">
              {summary.missingIndicators.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* SourceX AI Procurement-Specific Discovered Supplier Candidates & 6-Dimension Classification */}
      <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-4 text-xs text-sky-950 space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-sky-900">
              SourceX AI Discovered Suppliers (Procurement {detail.procurement.id.slice(0, 8)})
            </h3>
            <p className="text-sky-800">
              Public web discoveries remain classified as <strong>Advertised — Unconfirmed</strong> with{' '}
              <strong>Eligibility: unknown</strong> until explicitly confirmed via stored quotation and onboarded with a registered payee address.
            </p>
            {(sourcexResearch.sourcexAllowCount > 0 || sourcexResearch.sourcexDenyCount > 0) && (
              <p className="mt-1 text-[11px] text-sky-900">
                Gateway SourceX trace for this procurement: <strong>{sourcexResearch.sourcexAllowCount} ALLOW</strong> ·{' '}
                <strong>{sourcexResearch.sourcexDenyCount} DENY</strong>
              </p>
            )}
          </div>
          <span className="inline-flex items-center self-start rounded-full border border-sky-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-sky-900">
            {sourcexResearch.liveSerperCount > 0
              ? `Live Serper (${sourcexResearch.liveSerperCount})`
              : sourcexResearch.syntheticSerperCount > 0
                ? `Synthetic Serper (${sourcexResearch.syntheticSerperCount})`
                : 'No Discovery Run Yet'}
          </span>
        </div>

        {sourcexResearch.candidates.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-sky-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <caption className="sr-only">
                SourceX AI discovered supplier candidates for this procurement with advertised prices, source provenance, and verification status
              </caption>
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Supplier &amp; Product</th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Advertised Price</th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Delivery</th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Source &amp; Retrieved</th>
                  <th scope="col" className="px-3 py-2 text-left font-medium text-slate-600">Verification &amp; Eligibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sourcexResearch.candidates.map((cand) => {
                  const primaryUrl = cand.source_urls[0] ?? '';
                  const isSafeHttps = primaryUrl.startsWith('https://');
                  return (
                    <tr key={cand.candidate_id}>
                      <td className="px-3 py-2 align-top">
                        <p className="font-semibold text-slate-900">{cand.supplier_name}</p>
                        <p className="text-[11px] text-slate-500">{cand.product_name}</p>
                        <span
                          className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            cand.search_source === 'serper_live'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {cand.search_source === 'serper_live' ? 'Live Serper' : 'Synthetic Serper'}
                        </span>
                      </td>
                      <td className="px-3 py-2 align-top text-slate-800">
                        <p className="font-medium">
                          {cand.advertised_unit_price !== null
                            ? `${cand.currency} ${cand.advertised_unit_price} / unit`
                            : 'Not advertised'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {cand.estimated_total_lkr !== null
                            ? `Est. LKR ${cand.estimated_total_lkr}`
                            : 'Manual LKR confirmation required'}
                        </p>
                      </td>
                      <td className="px-3 py-2 align-top text-slate-700">
                        {cand.delivery_days !== null ? `${cand.delivery_days} days` : 'Unstated'}
                      </td>
                      <td className="px-3 py-2 align-top">
                        {isSafeHttps ? (
                          <a
                            href={primaryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sky-700 underline break-all hover:text-sky-900"
                          >
                            {primaryUrl}
                          </a>
                        ) : (
                          <span className="text-slate-500">No verified HTTPS URL</span>
                        )}
                        <p className="mt-0.5 text-[11px] text-slate-500">{cand.retrieved_at}</p>
                      </td>
                      <td className="px-3 py-2 align-top space-y-1">
                        <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-900">
                          Advertised — Unconfirmed
                        </span>
                        <p className="text-[11px] text-slate-600">
                          Eligibility: <strong>{cand.eligibility_status}</strong> · Settlement:{' '}
                          <strong>{cand.classification.settlement_ready ? 'Ready' : 'Blocked'}</strong>
                        </p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[11px] text-sky-800">
            No SourceX supplier discovery results recorded for procurement {detail.procurement.id} yet.
          </p>
        )}
      </div>
    </div>
  );
}
