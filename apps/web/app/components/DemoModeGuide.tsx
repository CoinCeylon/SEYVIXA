'use client';

import React, { useState } from 'react';
import Link from 'next/link';

const DEMO_STEPS = [
  {
    layer: '1. Intelligence Layer',
    title: 'Request, SourceX & Quote Comparison',
    summary: 'Submit a procurement request, inspect AI-parsed requirements (IntentGuard), supplier discovery (SourceX), and Ed25519 quotation verification (QuoteShield).',
    href: '/workspace',
    cta: 'Open Workspace',
  },
  {
    layer: '2. Trust & Financial Control Layer',
    title: 'Policy Gateway, BudgetGuard & Owner Approval',
    summary: 'Inspect least-privilege agent grants, atomic Internal Ledger budget reservations, ActionTwin dry-run simulation, and explicit human approval.',
    href: '/trust',
    cta: 'Open Trust Centre',
  },
  {
    layer: '3. Privacy & Settlement Layer',
    title: 'Midnight Eligibility Proof & Cardano Preprod Escrow',
    summary: 'Review Midnight zero-knowledge supplier eligibility (Level 1 Preview / Level 2 Fallback) and Cardano Preprod conditional escrow + signed receipt.v0.',
    href: '/settlement',
    cta: 'Open Settlement',
  },
  {
    layer: '4. Accountability Layer',
    title: 'AI Intelligence Overview & Immutable Audit Trail',
    summary: 'Verify real provenance badges across all six AI capabilities and inspect the immutable gateway decision log.',
    href: '/ai',
    cta: 'Open AI Overview',
  },
] as const;

export default function DemoModeGuide() {
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-4 rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/20 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center rounded-full bg-[#FF3B10] px-2 py-0.5 font-semibold text-white">
            Guided Demo Mode
          </span>
          <span className="text-slate-700 dark:text-slate-200 font-medium">
            5-Layer TrustOS Walkthrough (all technical dashboards remain fully accessible)
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
          aria-expanded={open}
        >
          {open ? 'Hide Walkthrough' : 'Start Guided Tour'}
        </button>
      </div>

      {open && (
        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {DEMO_STEPS.map((step) => (
            <div
              key={step.layer}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col justify-between gap-2"
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#C22B0A] dark:text-orange-400">
                  {step.layer}
                </div>
                <div className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {step.title}
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {step.summary}
                </p>
              </div>
              <Link
                href={step.href}
                className="inline-flex items-center justify-center rounded-md bg-slate-900 dark:bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90"
              >
                {step.cta}
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
