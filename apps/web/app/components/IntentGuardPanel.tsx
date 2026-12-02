'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { ProcurementDetailResponse } from '../../lib/api';
import { summarizeIntentGuardForUi } from '../../lib/ai-panels';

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

      {/* SourceX AI Supplier Discovery & Quotation Classification Guardrail */}
      <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3.5 text-xs text-sky-950 space-y-1">
        <p className="font-semibold text-sky-900">
          SourceX AI Supplier Discovery Guardrail (6-Dimension Evidence Model)
        </p>
        <p className="text-sky-800">
          Public web discoveries remain classified as <strong>advertised / unconfirmed</strong> with{' '}
          <strong>unknown</strong> Midnight eligibility until explicitly confirmed via stored quotation and onboarded with a registered payee address.
        </p>
      </div>
    </div>
  );
}
