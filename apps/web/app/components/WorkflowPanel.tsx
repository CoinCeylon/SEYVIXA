'use client';

import React, { useId, useState } from 'react';
import Link from 'next/link';
import type { ProcurementDetailResponse, ProcurementWorkflow, WorkflowStepSummary } from '@seyvixa/shared';
import { formatLkr } from '../../lib/format';
import { postWorkflowControl } from '../../lib/dv3-flows';

export interface WorkflowPanelProps {
  readonly procurementId: string;
  readonly detail: ProcurementDetailResponse;
  readonly source: 'api' | 'mock';
  readonly onWorkflowUpdated?: (workflow: ProcurementWorkflow) => void;
}

function statusPillClass(status: string): string {
  switch (status) {
    case 'SUCCEEDED':
    case 'APPROVED':
    case 'COMPLETED':
      return 'border-emerald-300 bg-emerald-50 text-emerald-900';
    case 'AWAITING_OWNER_APPROVAL':
    case 'AWAITING_APPROVAL':
    case 'SETTLEMENT_PREPARED':
    case 'FALLBACK':
      return 'border-amber-300 bg-amber-50 text-amber-900';
    case 'FAILED':
    case 'REJECTED':
      return 'border-red-300 bg-red-50 text-red-900';
    case 'CANCELLED':
      return 'border-slate-300 bg-slate-100 text-slate-700';
    default:
      return 'border-indigo-200 bg-indigo-50 text-indigo-800';
  }
}

const PHASES: ReadonlyArray<{ readonly key: WorkflowStepSummary['phase']; readonly title: string }> = [
  { key: 'PROPOSAL', title: 'Proposal Generation (Steps 1–9)' },
  { key: 'APPROVAL', title: 'Owner Approval Gate (Step 10)' },
  { key: 'EXECUTION', title: 'Policy Gateway Execution (Steps 11–12)' },
  { key: 'SETTLEMENT', title: 'Escrow & Receipt (Steps 13–14)' },
];

export default function WorkflowPanel({
  procurementId,
  detail,
  source,
  onWorkflowUpdated,
}: WorkflowPanelProps) {
  const quoteSelectId = useId();
  const rejectReasonId = useId();

  const [workflow, setWorkflow] = useState<ProcurementWorkflow | null>(detail.workflow ?? null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>(
    detail.workflow?.selected_quote_id ?? detail.quotes[0]?.id ?? '',
  );
  const [rejectReason, setRejectReason] = useState<string>('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeWorkflow = workflow ?? detail.workflow ?? null;
  const isLive = source === 'api';

  const runAction = async (
    action: 'start' | 'retry' | 'cancel' | 'approve' | 'reject',
  ) => {
    if (!isLive || !procurementId) return;
    setBusyAction(action);
    setErrorMsg(null);
    try {
      const payload =
        action === 'start' || action === 'retry'
          ? {
              action,
              ...(selectedQuoteId ? { quote_id: selectedQuoteId } : {}),
              idempotency_key: `ui-${procurementId}-${action === 'start' ? 'start' : Date.now()}`,
            }
          : action === 'approve' && activeWorkflow
            ? {
                action: 'approve' as const,
                ...(activeWorkflow.selected_quote_id ? { quote_id: activeWorkflow.selected_quote_id } : {}),
                ...(activeWorkflow.selected_quote_revision
                  ? { expected_quote_revision: activeWorkflow.selected_quote_revision }
                  : {}),
                ...(activeWorkflow.selected_quote_hash
                  ? { expected_quote_hash: activeWorkflow.selected_quote_hash }
                  : {}),
                ...(activeWorkflow.selected_amount_lkr
                  ? { expected_amount_lkr: activeWorkflow.selected_amount_lkr }
                  : {}),
                ...(activeWorkflow.selected_recipient
                  ? { expected_recipient: activeWorkflow.selected_recipient }
                  : {}),
              }
            : {
                action,
                ...(rejectReason.trim() ? { reason: rejectReason.trim() } : {}),
              };
      const updated = await postWorkflowControl(procurementId, payload);
      setWorkflow(updated);
      onWorkflowUpdated?.(updated);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const snap = (activeWorkflow?.state_snapshot ?? {}) as Record<string, unknown>;
  const finSnap = snap.finance_evaluation as
    | { total_budget_lkr?: string; available_lkr?: string; proposed_lkr?: string; within_budget?: boolean }
    | undefined;
  const atSnap = snap.action_twin as
    | { simulation_outcome?: string; snapshot_ttl_seconds?: number; explanation?: { summary?: string } }
    | undefined;
  const sxSnap = snap.sourcex as { candidates_count?: number; mode?: string } | undefined;

  return (
    <section
      aria-label="Connected AI Procurement Workflow"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
    >
      {/* Header & Primary Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              Owner-Controlled AI Procurement Workflow
            </h2>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                activeWorkflow
                  ? statusPillClass(activeWorkflow.status)
                  : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {activeWorkflow ? activeWorkflow.status : 'READY TO START'}
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Connects IntentGuard AI, TrustRAG, SourceX AI, Procurement Agent, QuoteShield AI, Finance Agent, BudgetGuard,
            and ActionTwin AI into one persisted workflow. Agents can never approve their own financial actions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void runAction('start')}
            disabled={!isLive || busyAction !== null}
            className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50"
          >
            {busyAction === 'start' ? 'Starting Workflow...' : 'Start AI Procurement'}
          </button>

          {activeWorkflow && (activeWorkflow.status === 'FAILED' || activeWorkflow.status === 'REJECTED' || activeWorkflow.status === 'CANCELLED') && (
            <button
              type="button"
              onClick={() => void runAction('retry')}
              disabled={!isLive || busyAction !== null}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {busyAction === 'retry' ? 'Retrying...' : 'Retry Workflow'}
            </button>
          )}

          {activeWorkflow &&
            (activeWorkflow.status === 'AWAITING_OWNER_APPROVAL' ||
              activeWorkflow.status === 'FAILED' ||
              activeWorkflow.status === 'PENDING') && (
              <button
                type="button"
                onClick={() => void runAction('cancel')}
                disabled={!isLive || busyAction !== null}
                className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Cancel
              </button>
            )}
        </div>
      </div>

      {/* Honest Offline / Mock Mode Disclosure */}
      {!isLive && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
          <strong>Mock mode (gateway offline):</strong> Live AI procurement orchestration requires an authenticated
          gateway session. Local fixtures are never executed as real workflow results.
        </div>
      )}

      {/* Optional Quote Selector before Starting */}
      {detail.quotes.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <div className="flex-1">
            <label htmlFor={quoteSelectId} className="block font-semibold text-slate-800 mb-1">
              Target Quotation (optional — defaults to lowest compliant quote)
            </label>
            <select
              id={quoteSelectId}
              value={selectedQuoteId}
              onChange={(e) => setSelectedQuoteId(e.target.value)}
              disabled={!isLive || busyAction !== null}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              {detail.quotes.map((q) => {
                const qData = (q.quote_data && typeof q.quote_data === 'object' ? q.quote_data : {}) as Record<
                  string,
                  unknown
                >;
                const name = typeof qData.supplier_name === 'string' ? qData.supplier_name : `Supplier ${q.supplier_id.slice(0, 8)}`;
                return (
                  <option key={q.id} value={q.id}>
                    {name} — {formatLkr(q.amount)} ({q.id.slice(0, 8)}…)
                  </option>
                );
              })}
            </select>
          </div>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900">
          Workflow request failed: {errorMsg}
        </div>
      )}

      {activeWorkflow?.last_error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50/80 p-3 text-xs text-red-900">
          <strong>Latest Workflow Notice:</strong> {activeWorkflow.last_error}
        </div>
      )}

      {/* Live 4-Phase Progress Tracker & Individual Agent Status */}
      {activeWorkflow ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {PHASES.map((phase) => {
              const phaseSteps = activeWorkflow.steps.filter((s) => s.phase === phase.key);
              return (
                <div key={phase.key} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">{phase.title}</h3>
                  <ul className="space-y-2">
                    {phaseSteps.map((st) => (
                      <li
                        key={st.step}
                        className="flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-white p-2.5 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold text-slate-900">{st.label}</div>
                          <div className="text-[11px] text-slate-500">Agent: {st.agent}</div>
                          <div className="text-[11px] text-slate-700">{st.summary}</div>
                        </div>
                        <span
                          className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPillClass(st.status)}`}
                        >
                          {st.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Discovery, Financial Impact & ActionTwin Summary Strip */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3.5 space-y-1">
              <div className="font-bold text-sky-950">Supplier Discovery (SourceX)</div>
              <div className="text-sky-900">
                Candidates: <strong>{sxSnap?.candidates_count ?? 0}</strong> ({sxSnap?.mode ?? 'not run'})
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 space-y-1">
              <div className="font-bold text-blue-950">Financial Impact (Simulated LKR)</div>
              <div className="font-mono text-blue-900">
                Proposed: <strong>{formatLkr(finSnap?.proposed_lkr ?? activeWorkflow.selected_amount_lkr ?? '0.00')}</strong>
                {finSnap?.total_budget_lkr ? ` / ${formatLkr(finSnap.total_budget_lkr)}` : ''}
              </div>
            </div>
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-1">
              <div className="font-bold text-indigo-950">ActionTwin Simulation</div>
              <div className="text-indigo-900">
                Outcome: <strong>{atSnap?.simulation_outcome ?? 'Pending'}</strong>
                {atSnap?.snapshot_ttl_seconds ? ` (${atSnap.snapshot_ttl_seconds}s TTL)` : ''}
              </div>
            </div>
          </div>

          {/* Step 10: Explicit Owner Approval & Rejection Gate */}
          {activeWorkflow.status === 'AWAITING_OWNER_APPROVAL' && (
            <fieldset className="rounded-xl border-2 border-amber-300 bg-amber-50/70 p-4 space-y-3 text-xs">
              <legend className="px-2 font-bold text-amber-950">
                Owner Approval Required — Bound Exact Proposal
              </legend>
              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 font-mono text-[11px]">
                <div className="rounded border border-amber-200 bg-white p-2">
                  <dt className="text-slate-500">Quote ID &amp; Revision</dt>
                  <dd className="text-slate-900">
                    {activeWorkflow.selected_quote_id?.slice(0, 8)}… · rev #{activeWorkflow.selected_quote_revision ?? 1}
                  </dd>
                </div>
                <div className="rounded border border-amber-200 bg-white p-2">
                  <dt className="text-slate-500">Canonical Quote Hash</dt>
                  <dd className="text-slate-900 break-all">
                    {activeWorkflow.selected_quote_hash?.slice(0, 16) ?? 'N/A'}…
                  </dd>
                </div>
                <div className="rounded border border-amber-200 bg-white p-2">
                  <dt className="text-slate-500">Exact Simulated LKR</dt>
                  <dd className="font-bold text-slate-900">
                    {formatLkr(activeWorkflow.selected_amount_lkr ?? '0.00')}
                  </dd>
                </div>
                <div className="rounded border border-amber-200 bg-white p-2">
                  <dt className="text-slate-500">Registered Recipient</dt>
                  <dd className="text-slate-900 break-all">
                    {activeWorkflow.selected_recipient ? `${activeWorkflow.selected_recipient.slice(0, 18)}…` : 'Unregistered'}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label htmlFor={rejectReasonId} className="block font-medium text-amber-950 mb-1">
                    Optional Rejection / Cancellation Reason
                  </label>
                  <input
                    id={rejectReasonId}
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="e.g. Price too high or prefer another supplier"
                    className="w-full rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  />
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void runAction('approve')}
                    disabled={!isLive || busyAction !== null}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {busyAction === 'approve' ? 'Approving...' : 'Approve & Evaluate Gateway Action'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void runAction('reject')}
                    disabled={!isLive || busyAction !== null}
                    className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    {busyAction === 'reject' ? 'Rejecting...' : 'Reject Proposal'}
                  </button>
                </div>
              </div>
            </fieldset>
          )}

          {/* Execution, Settlement & Receipt Handoff */}
          {(activeWorkflow.status === 'SETTLEMENT_PREPARED' || activeWorkflow.status === 'COMPLETED') && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="font-bold text-emerald-950">
                  Gateway Action Evaluated &amp; Ready for CIP-30 Wallet Settlement
                </div>
                <div className="font-mono text-emerald-900">
                  Escrow Action: {activeWorkflow.escrow_action_id?.slice(0, 12) ?? 'Pending'}… · Receipt:{' '}
                  {activeWorkflow.receipt_id ? activeWorkflow.receipt_id.slice(0, 12) : 'Pending on-chain confirmation'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <Link
                  href={`/trust?procurement_id=${encodeURIComponent(procurementId)}`}
                  className="rounded-lg bg-slate-900 px-3.5 py-2 font-semibold text-white hover:bg-slate-800"
                >
                  Sign on Screen 2 (/trust)
                </Link>
                <Link
                  href={`/settlement?procurement_id=${encodeURIComponent(procurementId)}`}
                  className="rounded-lg border border-emerald-400 bg-white px-3.5 py-2 font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  Open Screen 3 (/settlement)
                </Link>
              </div>
            </div>
          )}

          {/* Append-Only Workflow History Table */}
          <div
            role="region"
            aria-label="Workflow audit history"
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <caption className="bg-slate-50 px-4 py-2 text-left font-semibold text-slate-800 border-b border-slate-200">
                Persisted Workflow Audit History ({activeWorkflow.events.length} events — append-only)
              </caption>
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Step</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Agent / Actor</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Status</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Details</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Timestamp (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {activeWorkflow.events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-900 whitespace-nowrap">{ev.step_name}</td>
                    <td className="px-4 py-2 text-slate-800 whitespace-nowrap">{ev.agent_name}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPillClass(ev.status)}`}>
                        {ev.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-700">
                      {ev.error_message ?? (typeof ev.detail.summary === 'string' ? ev.detail.summary : ev.status)}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">{ev.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
          Click <strong>Start AI Procurement</strong> above to run Steps 1–9 (IntentGuard, TrustRAG, SourceX, Procurement
          Agent, QuoteShield, Finance Agent, BudgetGuard, and ActionTwin) and pause for your explicit owner approval.
        </div>
      )}
    </section>
  );
}
