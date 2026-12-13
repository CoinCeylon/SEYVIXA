'use client';

import React from 'react';
import Link from 'next/link';
import type { ProcurementDetailResponse } from '@seyvixa/shared';
import {
  deriveWorkflowGuidance,
  type GuidedStepState,
} from '../../lib/workflow-guidance';

const STEP_BADGE_STYLES: Record<GuidedStepState, string> = {
  done: 'border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  current: 'border-brand/40 bg-brand-tint text-brand-text',
  attention: 'border-amber-600/35 bg-amber-500/10 text-amber-900 dark:text-amber-300',
  blocked: 'border-rose-600/35 bg-rose-500/10 text-rose-800 dark:text-rose-300',
  pending: 'border-border bg-muted text-muted-foreground',
  empty: 'border-border bg-muted/60 text-muted-foreground',
};

const STEP_RING_STYLES: Record<GuidedStepState, string> = {
  done: 'bg-emerald-600 text-white',
  current: 'bg-brand text-brand-on',
  attention: 'bg-amber-600 text-white',
  blocked: 'bg-rose-600 text-white',
  pending: 'border border-border bg-card text-muted-foreground',
  empty: 'border border-dashed border-border bg-card text-muted-foreground',
};

export interface WorkflowGuidedHeaderProps {
  detail: ProcurementDetailResponse | null;
  source: 'api' | 'mock' | null;
  guidedDemoActive?: boolean;
}

export default function WorkflowGuidedHeader({
  detail,
  source,
  guidedDemoActive = false,
}: WorkflowGuidedHeaderProps) {
  const guidance = deriveWorkflowGuidance(detail, source);
  const { nextAction, steps, isMockOrCached } = guidance;

  return (
    <div className="space-y-4">
      {/* Next-Action Card: one primary call to action */}
      <section
        aria-label="Recommended next action"
        className={`rounded-xl border bg-card p-5 shadow-[0_1px_2px_rgba(17,17,24,0.04)] ${
          guidedDemoActive
            ? 'border-brand ring-2 ring-brand/25'
            : 'border-border'
        }`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full border border-brand/30 bg-brand-tint px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-brand-text">
                {nextAction.badge}
              </span>
              {isMockOrCached && (
                <span className="inline-flex items-center rounded-full border border-amber-600/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                  SAMPLE / CACHED DATA
                </span>
              )}
              {guidedDemoActive && (
                <span className="inline-flex items-center rounded-full border border-emerald-600/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                  GUIDED DEMO PATH
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold tracking-tight text-foreground">
              {nextAction.title}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
              {nextAction.reason}
            </p>
          </div>

          <div className="shrink-0">
            <Link
              href={nextAction.href}
              className="inline-flex min-h-10 w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-brand-on transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <span>{nextAction.ctaLabel}</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 5-step Guided Path Stepper */}
      <nav
        aria-label="Procurement workflow steps"
        className="rounded-xl border border-border bg-card p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Guided Workflow · Quotes → Supplier check → Approve → Escrow → Receipt
          </p>
          <span className="text-[11px] text-muted-foreground">
            Statuses reflect stored gateway records only
          </span>
        </div>

        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((step) => {
            const isNextStep = nextAction.stepId === step.id;
            return (
              <li key={step.id} className="min-w-0">
                <Link
                  href={step.href}
                  aria-current={isNextStep ? 'step' : undefined}
                  className={`group flex h-full flex-col justify-between gap-2.5 rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    isNextStep
                      ? 'border-brand bg-brand-tint/40'
                      : guidedDemoActive
                        ? 'border-brand/40 bg-background hover:border-brand'
                        : 'border-border bg-background hover:border-brand/50 hover:bg-muted/30'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${STEP_RING_STYLES[step.state]}`}
                          aria-hidden="true"
                        >
                          {step.state === 'done' ? '✓' : step.number}
                        </span>
                        <span className="truncate text-xs font-semibold text-foreground group-hover:text-brand-text">
                          {step.label}
                        </span>
                      </span>
                    </div>

                    <span
                      className={`inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${STEP_BADGE_STYLES[step.state]}`}
                    >
                      {step.statusLabel}
                    </span>
                  </div>

                  <p className="text-[11px] leading-snug text-muted-foreground">
                    {step.detail}
                  </p>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
