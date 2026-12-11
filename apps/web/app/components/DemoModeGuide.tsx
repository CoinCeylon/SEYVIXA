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
    <div className="mb-4 rounded-xl border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(17,17,24,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 text-xs">
          <span className="inline-flex items-center rounded-md border border-brand/20 bg-brand-tint px-2 py-0.5 text-[11px] font-semibold text-brand-text">
            Quick tour
          </span>
          <span className="text-muted-foreground font-medium">
            See how procurement requests, owner approvals, and testnet escrow work together.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          aria-expanded={open}
        >
          {open ? 'Hide tour' : 'Start tour'}
        </button>
      </div>

      {open && (
        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {DEMO_STEPS.map((step) => (
            <div
              key={step.layer}
              className="rounded-lg border border-border bg-background p-3.5 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="text-[11px] font-semibold tracking-wide text-brand-text">
                  {step.layer}
                </div>
                <div className="mt-0.5 text-xs font-semibold text-foreground">
                  {step.title}
                </div>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {step.summary}
                </p>
              </div>
              <Link
                href={step.href}
                className="inline-flex items-center justify-center rounded-md bg-brand px-2.5 py-1.5 text-xs font-semibold text-brand-on hover:bg-brand-hover transition-colors"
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
