'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { formatLkr } from '../../lib/format';
import {
  REQUIRED_PERSISTENT_LABELS,
  buildOfflineActionTwinPreview,
  postSimulateAction,
} from '../../lib/dv3-flows';
import type {
  ActionTwinActionType,
  ActionTwinLanguage,
  ActionTwinOutcome,
  ActionTwinSimulateRequest,
  ActionTwinSimulationResult,
  ActionTwinWhatIf,
  ProcurementDetailResponse,
} from '@seyvixa/shared';

export interface ActionTwinPanelProps {
  readonly procurementId: string;
  readonly detail: ProcurementDetailResponse | null;
  readonly selectedQuoteId: string;
  readonly onSelectQuoteId?: (quoteId: string) => void;
  readonly isMockSource: boolean;
  readonly initialSimulation?: ActionTwinSimulationResult | null;
  readonly evaluatedActionId?: string;
}

const ACTION_TYPE_OPTIONS: ReadonlyArray<{ value: ActionTwinActionType; label: string }> = [
  { value: 'ESCROW_LOCK', label: 'ESCROW_LOCK — Lock Preprod Escrow' },
  { value: 'PROPOSE_PURCHASE', label: 'PROPOSE_PURCHASE — Propose Purchase' },
  { value: 'BUDGET_RESERVE', label: 'BUDGET_RESERVE — Reserve Simulated LKR' },
  { value: 'ESCROW_RELEASE', label: 'ESCROW_RELEASE — Release Escrow' },
  { value: 'ESCROW_REFUND', label: 'ESCROW_REFUND — Refund Escrow' },
];

const LANGUAGE_OPTIONS: ReadonlyArray<{ value: ActionTwinLanguage; label: string }> = [
  { value: 'en', label: 'English (EN)' },
  { value: 'ta', label: 'தமிழ் (TA)' },
  { value: 'si', label: 'සිංහල (SI)' },
];

function outcomeBadgeStyles(outcome: ActionTwinOutcome): {
  readonly badge: string;
  readonly banner: string;
  readonly label: string;
} {
  switch (outcome) {
    case 'WOULD_ALLOW':
      return {
        badge: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        banner: 'border-emerald-200 bg-emerald-50/70 text-emerald-950',
        label: 'WOULD ALLOW (Preview Only)',
      };
    case 'WOULD_REQUIRE_APPROVAL':
      return {
        badge: 'bg-amber-100 text-amber-900 border-amber-300',
        banner: 'border-amber-200 bg-amber-50/70 text-amber-950',
        label: 'WOULD REQUIRE OWNER APPROVAL',
      };
    case 'WOULD_DENY':
      return {
        badge: 'bg-red-100 text-red-900 border-red-300',
        banner: 'border-red-200 bg-red-50/80 text-red-950',
        label: 'WOULD DENY',
      };
    default:
      return {
        badge: 'bg-slate-200 text-slate-800 border-slate-300',
        banner: 'border-slate-300 bg-slate-100 text-slate-900',
        label: 'INDETERMINATE',
      };
  }
}

function checkStatusBadge(status: string): string {
  switch (status) {
    case 'PASS':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'FAIL':
      return 'bg-red-100 text-red-800 border-red-300';
    case 'WARN':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}

export default function ActionTwinPanel({
  procurementId,
  detail,
  selectedQuoteId,
  onSelectQuoteId,
  isMockSource,
  initialSimulation = null,
  evaluatedActionId,
}: ActionTwinPanelProps) {
  const quoteSelectId = useId();
  const actionTypeSelectId = useId();
  const langSelectId = useId();
  const whatIfAmountId = useId();
  const whatIfQtyId = useId();
  const whatIfEligId = useId();
  const whatIfBudgetId = useId();
  const whatIfPayeeId = useId();

  const [actionType, setActionType] = useState<ActionTwinActionType>('ESCROW_LOCK');
  const [language, setLanguage] = useState<ActionTwinLanguage>('en');

  // What-If controls
  const [whatIfAmount, setWhatIfAmount] = useState<string>('');
  const [whatIfQuantity, setWhatIfQuantity] = useState<string>('');
  const [whatIfEligibility, setWhatIfEligibility] = useState<'' | 'eligible' | 'ineligible' | 'unknown'>('');
  const [whatIfAvailableBudget, setWhatIfAvailableBudget] = useState<string>('');
  const [whatIfPayeeAddress, setWhatIfPayeeAddress] = useState<string>('');
  const [whatIfGrantRevoked, setWhatIfGrantRevoked] = useState<boolean>(false);
  const [whatIfGrantExpired, setWhatIfGrantExpired] = useState<boolean>(false);
  const [whatIfQuoteExpired, setWhatIfQuoteExpired] = useState<boolean>(false);

  const baselineFromDetail = initialSimulation ?? detail?.action_twin ?? null;
  const [simulation, setSimulation] = useState<ActionTwinSimulationResult | null>(baselineFromDetail);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = typeof setInterval !== 'undefined' ? setInterval(() => setNowMs(Date.now()), 15_000) : null;
    return () => {
      if (timer) clearInterval(timer);
    };
  }, []);

  const buildWhatIfPayload = (): ActionTwinWhatIf | undefined => {
    const payload: Record<string, unknown> = {};
    if (whatIfAmount.trim()) payload.amount_lkr = whatIfAmount.trim();
    if (whatIfQuantity.trim()) {
      const parsedQty = Number.parseInt(whatIfQuantity.trim(), 10);
      if (Number.isInteger(parsedQty) && parsedQty > 0) {
        payload.quantity = parsedQty;
      }
    }
    if (whatIfEligibility) payload.supplier_eligibility = whatIfEligibility;
    if (whatIfAvailableBudget.trim()) payload.available_budget_lkr = whatIfAvailableBudget.trim();
    if (whatIfPayeeAddress.trim()) payload.payee_address = whatIfPayeeAddress.trim();
    if (whatIfGrantRevoked) payload.agent_grant_revoked = true;
    if (whatIfGrantExpired) payload.agent_grant_expired = true;
    if (whatIfQuoteExpired) payload.quote_expired = true;
    return Object.keys(payload).length > 0 ? (payload as ActionTwinWhatIf) : undefined;
  };

  const runSimulation = async (opts?: {
    readonly overrideActionType?: ActionTwinActionType;
    readonly overrideQuoteId?: string;
    readonly overrideLang?: ActionTwinLanguage;
    readonly clearWhatIf?: boolean;
  }) => {
    const effectiveActionType = opts?.overrideActionType ?? actionType;
    const effectiveQuoteId = (opts?.overrideQuoteId ?? selectedQuoteId) || undefined;
    const effectiveLang = opts?.overrideLang ?? language;
    const effectiveWhatIf = opts?.clearWhatIf ? undefined : buildWhatIfPayload();

    if (!procurementId) return;

    const req: ActionTwinSimulateRequest = {
      procurement_id: procurementId,
      action_type: effectiveActionType,
      ...(effectiveQuoteId ? { quote_id: effectiveQuoteId } : {}),
      ...(evaluatedActionId && !opts?.clearWhatIf ? { action_id: evaluatedActionId } : {}),
      language: effectiveLang,
      ...(effectiveWhatIf ? { what_if: effectiveWhatIf } : {}),
    };

    if (isMockSource) {
      if (detail) {
        setSimulation(buildOfflineActionTwinPreview({ detail, request: req }));
        setSimError(null);
      }
      return;
    }

    setIsSimulating(true);
    setSimError(null);
    try {
      const result = await postSimulateAction(req);
      setSimulation(result);
      setNowMs(Date.now());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSimError(msg);
    } finally {
      setIsSimulating(false);
    }
  };

  // Sync baseline simulation on first mount / procurement detail refresh when no active custom simulation overrides it.
  useEffect(() => {
    if (initialSimulation) {
      setSimulation(initialSimulation);
      return;
    }
    if (isMockSource && detail) {
      const req: ActionTwinSimulateRequest = {
        procurement_id: procurementId || detail.procurement.id,
        action_type: actionType,
        ...(selectedQuoteId ? { quote_id: selectedQuoteId } : {}),
        language,
      };
      setSimulation(buildOfflineActionTwinPreview({ detail, request: req }));
      return;
    }
    if (detail?.action_twin && (!selectedQuoteId || detail.action_twin.context.quote_id === selectedQuoteId)) {
      setSimulation(detail.action_twin);
    }
  }, [initialSimulation, isMockSource, detail, procurementId, selectedQuoteId, actionType, language]);

  const isSnapshotStale = useMemo(() => {
    if (!simulation) return false;
    if (simulation.freshness_status === 'STALE') return true;
    const expiresMs = Date.parse(simulation.snapshot_expires_at);
    return !Number.isNaN(expiresMs) && nowMs > expiresMs;
  }, [simulation, nowMs]);

  const handleResetWhatIf = () => {
    setWhatIfAmount('');
    setWhatIfQuantity('');
    setWhatIfEligibility('');
    setWhatIfAvailableBudget('');
    setWhatIfPayeeAddress('');
    setWhatIfGrantRevoked(false);
    setWhatIfGrantExpired(false);
    setWhatIfQuoteExpired(false);
    void runSimulation({ clearWhatIf: true });
  };

  const quotes = detail?.quotes ?? [];
  const styles = simulation ? outcomeBadgeStyles(simulation.simulation_outcome) : null;
  const clampedUtilBar = simulation ? Math.min(100, Math.max(0, simulation.financial_impact.utilisation_pct)) : 0;
  const activeQuoteShield =
    simulation?.quote_shield ??
    detail?.quote_authenticity?.find((q) => q.quote_id === selectedQuoteId) ??
    null;

  return (
    <section
      aria-label="ActionTwin AI Pre-Execution Digital Twin"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">ActionTwin AI — Pre-Execution Preview</h2>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
              READ-ONLY SIMULATION
            </span>
            {simulation?.is_hypothetical && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                HYPOTHETICAL PREVIEW — NOT SUBMITTED TO GATEWAY
              </span>
            )}
            {isMockSource && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-slate-100 text-slate-800 border border-slate-300">
                Mock fixture preview (gateway offline)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600">
            Zero-side-effect digital twin over authoritative policy, budget, grant, and Cardano Preprod rules. Simulation never authorises execution, reserves funds, or creates execution tickets.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runSimulation()}
          disabled={isSimulating || !procurementId}
          className="inline-flex items-center justify-center rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 shrink-0"
        >
          {isSimulating ? 'Simulating...' : 'Run ActionTwin Preview'}
        </button>
      </div>

      {/* Controls: Quote selector, Action Type, Explanation Language */}
      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
        <legend className="px-1.5 text-xs font-semibold text-slate-800">
          Simulation Target &amp; Language
        </legend>

        <div>
          <label htmlFor={quoteSelectId} className="block text-xs font-medium text-slate-700 mb-1">
            Target Supplier Quotation
          </label>
          <select
            id={quoteSelectId}
            value={selectedQuoteId}
            onChange={(e) => {
              const nextQuoteId = e.target.value;
              onSelectQuoteId?.(nextQuoteId);
              if (!isMockSource) {
                void runSimulation({ overrideQuoteId: nextQuoteId });
              }
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            {quotes.length === 0 && <option value="">No quotes recorded yet</option>}
            {quotes.map((q) => {
              const qData =
                q.quote_data && typeof q.quote_data === 'object' && !Array.isArray(q.quote_data)
                  ? (q.quote_data as Record<string, unknown>)
                  : {};
              const name =
                typeof qData.supplier_name === 'string'
                  ? qData.supplier_name
                  : `Supplier ${q.supplier_id.slice(0, 8)}`;
              return (
                <option key={q.id} value={q.id}>
                  {name} — {formatLkr(q.amount)} ({q.id.slice(0, 8)}…)
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label htmlFor={actionTypeSelectId} className="block text-xs font-medium text-slate-700 mb-1">
            Action Type to Preview
          </label>
          <select
            id={actionTypeSelectId}
            value={actionType}
            onChange={(e) => {
              const nextType = e.target.value as ActionTwinActionType;
              setActionType(nextType);
              if (!isMockSource) {
                void runSimulation({ overrideActionType: nextType });
              }
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            {ACTION_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={langSelectId} className="block text-xs font-medium text-slate-700 mb-1">
            Explanation Language
          </label>
          <select
            id={langSelectId}
            value={language}
            onChange={(e) => {
              const nextLang = e.target.value as ActionTwinLanguage;
              setLanguage(nextLang);
              if (!isMockSource) {
                void runSimulation({ overrideLang: nextLang });
              }
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </fieldset>

      {simError && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900">
          ActionTwin simulation request failed: {simError}
        </div>
      )}

      {!simulation ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
          Select a quotation and click <strong>Run ActionTwin Preview</strong> to inspect policy, budget, and Cardano Preprod consequences without mutating state.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Outcome & Snapshot Freshness Banner */}
          <div className={`rounded-xl border p-4 space-y-3 ${styles?.banner ?? ''}`}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${styles?.badge ?? ''}`}>
                  {styles?.label}
                </span>
                {simulation.reason_codes.length > 0 && (
                  <span className="font-mono text-xs text-red-800 font-semibold">
                    [{simulation.reason_codes.join(', ')}]
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span
                  className={`px-2 py-0.5 rounded border ${
                    isSnapshotStale
                      ? 'bg-red-100 text-red-900 border-red-300 font-semibold'
                      : 'bg-white/80 text-slate-700 border-slate-300'
                  }`}
                >
                  {isSnapshotStale ? 'STALE SNAPSHOT — Refresh before acting' : `FRESH (${simulation.snapshot_ttl_seconds}s TTL)`}
                </span>
                <span className="text-slate-600">
                  Fingerprint: {simulation.snapshot_fingerprint.slice(0, 12)}…
                </span>
              </div>
            </div>

            {/* AI / Deterministic Explanation */}
            <div className="rounded-lg border border-slate-200/80 bg-white/90 p-3.5 space-y-1.5 text-xs text-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Owner Summary ({simulation.explanation.language.toUpperCase()})
                </span>
                <span className="text-[11px] font-mono text-slate-600">
                  {simulation.explanation.source === 'gemini_live'
                    ? 'AI Explained (Gemini — Cannot Override Gateway Verdict)'
                    : 'Deterministic Summary'}
                </span>
              </div>
              <p className="font-medium text-slate-900">{simulation.explanation.summary}</p>
              <p className="text-slate-700">{simulation.explanation.passed_summary}</p>
              <p className="text-slate-700">{simulation.explanation.failed_summary}</p>
              <p className="text-indigo-900 font-medium">Next: {simulation.explanation.next_action}</p>
            </div>
          </div>

          {/* Financial Impact & Canonical Diff */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Financial Impact (Simulated LKR)</h3>
                <span className="text-[11px] font-medium text-blue-800">
                  {REQUIRED_PERSISTENT_LABELS.simulatedBudget}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <span className="text-slate-500 block">Original Budget</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatLkr(simulation.financial_impact.original_budget_lkr)}
                  </span>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <span className="text-slate-500 block">Available Now</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatLkr(simulation.financial_impact.available_budget_lkr)}
                  </span>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <span className="text-slate-500 block">Proposed Spend</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatLkr(simulation.financial_impact.proposed_expenditure_lkr)}
                  </span>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <span className="text-slate-500 block">Projected Remaining</span>
                  <span
                    className={`font-mono font-semibold ${
                      simulation.financial_impact.budget_overflow ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatLkr(simulation.financial_impact.projected_remaining_lkr)}
                  </span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-700 mb-1">
                  <span>Simulated LKR Utilisation</span>
                  <span className="font-mono font-semibold">{simulation.financial_impact.utilisation_pct.toFixed(1)}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Simulated LKR budget utilisation"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(clampedUtilBar)}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
                >
                  <div
                    className={`h-full transition-all ${
                      simulation.financial_impact.budget_overflow ? 'bg-red-600' : 'bg-indigo-600'
                    }`}
                    style={{ width: `${clampedUtilBar}%` }}
                  />
                </div>
              </div>

              {simulation.financial_impact.budget_overflow && (
                <p className="text-xs font-semibold text-red-700">
                  Budget Shortfall: {formatLkr(simulation.financial_impact.shortfall_lkr)} over available simulated budget.
                </p>
              )}
              {simulation.financial_impact.concurrent_pressure_warning && (
                <p className="text-xs text-amber-800">
                  Active reservations on this procurement total {formatLkr(simulation.financial_impact.active_reservations_lkr)}.
                </p>
              )}
            </div>

            {/* Cardano Preprod Conditions Preview */}
            <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Cardano Preprod Conditions Preview</h3>
                <span className="text-[11px] font-medium text-purple-800">
                  {REQUIRED_PERSISTENT_LABELS.testnetAda}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Fixed Prototype Escrow:</dt>
                  <dd className="font-mono font-semibold text-slate-900">
                    {simulation.transaction_preview.escrow_amount_tada ?? 'N/A'} {simulation.transaction_preview.settlement_asset} ({simulation.transaction_preview.network})
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Escrow State / Stage:</dt>
                  <dd className="font-mono text-slate-900">
                    {simulation.transaction_preview.escrow_state} · {simulation.transaction_preview.inspection_stage}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Canonical Action Hash:</dt>
                  <dd className="font-mono text-slate-900 break-all">
                    {simulation.action_hash ? `${simulation.action_hash.slice(0, 16)}…` : 'Pending quote/parameters'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Commitment Salt:</dt>
                  <dd className="font-mono text-slate-700">
                    Hidden ({simulation.transaction_preview.commitment_status})
                  </dd>
                </div>
              </dl>

              <ul className="space-y-1 border-t border-purple-200/80 pt-2 text-[11px] text-slate-700 list-disc pl-4">
                {simulation.transaction_preview.expected_conditions.map((cond, idx) => (
                  <li key={idx}>{cond}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Changed fields & Approval Invalidation Warning */}
          {simulation.changed_fields.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-amber-950">
                  Parameter Diff &amp; Approval Binding ({simulation.requires_new_approval ? 'New CIP-30 Approval Required' : 'Non-material change'})
                </strong>
                <span className="text-amber-900">{simulation.approval_status_note}</span>
              </div>
              <ul className="space-y-1 font-mono text-[11px] text-amber-950">
                {simulation.changed_fields.map((diff) => (
                  <li key={diff.field}>
                    {diff.field}: {diff.original_value ?? 'none'} → {diff.revised_value ?? 'none'}{' '}
                    {diff.material ? '(changes canonical action_hash)' : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* QuoteShield AI — Separate Verified Quotation Authenticity & Fraud Evidence (AQT4-AQT6) */}
          {activeQuoteShield && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">QuoteShield AI — Quotation Authenticity</h3>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      activeQuoteShield.status === 'VERIFIED'
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        : activeQuoteShield.status === 'UNSIGNED'
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-red-100 text-red-900 border-red-300'
                    }`}
                  >
                    {activeQuoteShield.status === 'VERIFIED' ? 'VERIFIED Ed25519' : activeQuoteShield.status}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded border border-slate-300 bg-white font-mono text-[11px] text-slate-800">
                    Risk: {activeQuoteShield.risk_level}
                  </span>
                </div>
                <span className="text-[11px] text-slate-600">{activeQuoteShield.evidence_label}</span>
              </div>

              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 font-mono text-[11px]">
                <div className="rounded border border-slate-200 bg-white p-2">
                  <dt className="text-slate-500">Revision &amp; Quote Hash</dt>
                  <dd className="text-slate-900 break-all">
                    rev #{activeQuoteShield.revision_number} · {activeQuoteShield.quote_hash.slice(0, 14)}…
                  </dd>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2">
                  <dt className="text-slate-500">Supplier Signing Key</dt>
                  <dd className="text-slate-900 break-all">
                    {activeQuoteShield.signing_key_id ?? 'None (unsigned)'}
                    {activeQuoteShield.signing_key_status ? ` (${activeQuoteShield.signing_key_status})` : ''}
                  </dd>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2">
                  <dt className="text-slate-500">Payee &amp; Arithmetic</dt>
                  <dd className="text-slate-900">
                    Payee: {activeQuoteShield.payee_bound ? 'BOUND' : 'UNBOUND'} · Math:{' '}
                    {activeQuoteShield.arithmetic_valid ? 'EXACT' : 'MISMATCH'}
                  </dd>
                </div>
                <div className="rounded border border-slate-200 bg-white p-2">
                  <dt className="text-slate-500">Validity &amp; Injection</dt>
                  <dd className="text-slate-900">
                    Valid: {activeQuoteShield.within_validity ? 'YES' : 'EXPIRED'} · Injection:{' '}
                    {activeQuoteShield.prompt_injection_detected ? 'DETECTED' : 'CLEAN'}
                  </dd>
                </div>
              </dl>

              {activeQuoteShield.fraud_signals.length > 0 && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-1 text-red-900">
                  <strong className="block">QuoteShield Fraud / Integrity Alerts:</strong>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {activeQuoteShield.fraud_signals.map((sig, idx) => (
                      <li key={idx}>
                        <code className="font-mono font-semibold">{sig.code}</code> ({sig.severity}): {sig.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Responsive Security Checklist Table */}
          <div
            role="region"
            aria-label="ActionTwin deterministic security checks"
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <caption className="px-4 py-2 text-left font-semibold text-slate-800 bg-slate-50 border-b border-slate-200">
                ActionTwin Deterministic Security &amp; Policy Checks ({simulation.policy_version})
              </caption>
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Check</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Status</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Source</th>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">Evidence &amp; Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {simulation.checks.map((chk) => (
                  <tr key={chk.key}>
                    <th scope="row" className="px-4 py-2.5 text-left font-medium text-slate-900 whitespace-nowrap">
                      {chk.label}
                    </th>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${checkStatusBadge(chk.status)}`}>
                        {chk.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {chk.authority === 'HYPOTHETICAL_ASSUMPTION' ? 'What-If Override' : 'Server Snapshot'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {chk.reason_code && (
                        <code className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-red-800">
                          {chk.reason_code}
                        </code>
                      )}
                      {chk.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Snapshot Metadata & Limitations */}
          <div className="flex flex-col gap-1 text-[11px] text-slate-600 bg-slate-50 rounded-lg border border-slate-200 p-3">
            <div>
              Evaluated at <code className="font-mono">{simulation.evaluated_at}</code> · Expires at{' '}
              <code className="font-mono">{simulation.snapshot_expires_at}</code>
            </div>
            {simulation.limitations.map((lim, idx) => (
              <div key={idx}>• {lim}</div>
            ))}
          </div>
        </div>
      )}

      {/* What-If Simulator Controls */}
      <details className="rounded-lg border border-slate-200 bg-slate-50/50">
        <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-slate-900 flex items-center justify-between">
          <span>What-If Risk &amp; Policy Simulator (Hypothetical Overrides)</span>
          <span className="font-normal text-slate-600">Test price increases, grant revocation, or payee tampering safely</span>
        </summary>
        <div className="border-t border-slate-200 p-4 space-y-4">
          <fieldset className="space-y-4">
            <legend className="text-xs font-semibold text-slate-800">
              Hypothetical Parameters (Read-Only — Never Saved to Database)
            </legend>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor={whatIfAmountId} className="block text-xs font-medium text-slate-700 mb-1">
                  Simulated Amount (LKR)
                </label>
                <input
                  id={whatIfAmountId}
                  type="text"
                  inputMode="decimal"
                  value={whatIfAmount}
                  onChange={(e) => setWhatIfAmount(e.target.value)}
                  placeholder="e.g. 150000.00"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label htmlFor={whatIfQtyId} className="block text-xs font-medium text-slate-700 mb-1">
                  Simulated Quantity
                </label>
                <input
                  id={whatIfQtyId}
                  type="number"
                  min={1}
                  max={1000000}
                  value={whatIfQuantity}
                  onChange={(e) => setWhatIfQuantity(e.target.value)}
                  placeholder="e.g. 200"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label htmlFor={whatIfBudgetId} className="block text-xs font-medium text-slate-700 mb-1">
                  Simulated Available Budget (LKR)
                </label>
                <input
                  id={whatIfBudgetId}
                  type="text"
                  inputMode="decimal"
                  value={whatIfAvailableBudget}
                  onChange={(e) => setWhatIfAvailableBudget(e.target.value)}
                  placeholder="e.g. 40000.00"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900"
                />
              </div>

              <div>
                <label htmlFor={whatIfEligId} className="block text-xs font-medium text-slate-700 mb-1">
                  Supplier Eligibility Override
                </label>
                <select
                  id={whatIfEligId}
                  value={whatIfEligibility}
                  onChange={(e) =>
                    setWhatIfEligibility(e.target.value as '' | 'eligible' | 'ineligible' | 'unknown')
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                >
                  <option value="">Use server record</option>
                  <option value="eligible">Eligible</option>
                  <option value="ineligible">Ineligible</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor={whatIfPayeeId} className="block text-xs font-medium text-slate-700 mb-1">
                  Simulated Payee Address (Cardano Preprod)
                </label>
                <input
                  id={whatIfPayeeId}
                  type="text"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={whatIfPayeeAddress}
                  onChange={(e) => setWhatIfPayeeAddress(e.target.value)}
                  placeholder="addr_test1..."
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-800">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whatIfGrantRevoked}
                  onChange={(e) => setWhatIfGrantRevoked(e.target.checked)}
                />
                <span>Simulate agent grant revoked</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whatIfGrantExpired}
                  onChange={(e) => setWhatIfGrantExpired(e.target.checked)}
                />
                <span>Simulate agent grant expired</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whatIfQuoteExpired}
                  onChange={(e) => setWhatIfQuoteExpired(e.target.checked)}
                />
                <span>Simulate expired quotation</span>
              </label>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void runSimulation()}
                disabled={isSimulating || !procurementId}
                className="rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {isSimulating ? 'Simulating What-If...' : 'Evaluate What-If Scenario'}
              </button>
              <button
                type="button"
                onClick={handleResetWhatIf}
                disabled={isSimulating}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Reset to Server Baseline
              </button>
            </div>
          </fieldset>
        </div>
      </details>
    </section>
  );
}
