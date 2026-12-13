'use client';

import React, { useEffect, useId, useState } from 'react';
import defaultSettlement from '../../mocks/settlement.json';
import FallbackBadge from './FallbackBadge';
import EscrowLifecycleTracker from './EscrowLifecycleTracker';
import { ProofDetailsPanel } from './ui/Primitives';
import type { ProcurementDetailResponse } from '@seyvixa/shared';
import {
  PENDING_ESCROW_SESSION_KEY,
  REQUIRED_PERSISTENT_LABELS,
  postEvaluateEscrow,
  runEscrowSignAndExecuteFlow,
  type ExecuteActionResponse,
  type StoredApprovedLockSession,
} from '../../lib/dv3-flows';

export interface CardanoEscrowItem {
  level: 1 | 2 | 3;
  fallback_label: string;
  script_address: string;
  locked_amount_tada: string;
  lock_tx_id: string;
  lock_explorer_url: string;
  release_tx_id: string;
  release_explorer_url: string;
  status: 'LOCKED' | 'RELEASED' | 'REFUNDED';
}

export interface CardanoEscrowCardProps {
  cardano?: CardanoEscrowItem;
  procurementId?: string;
  isMockData?: boolean;
  controlsOnly?: boolean;
  initialLockActionId?: string | null;
  initialSettlementActionId?: string | null;
}

// DV5 B, Blueprint 4.3/13: stored state is evidence from the gateway, not independent verification.
export function StoredSettlementSummary({ detail }: { detail: ProcurementDetailResponse }) {
  const hasLifecycleAmounts = Boolean(detail.escrow_lifecycle?.locked_amount_tada && detail.escrow_lifecycle?.script_address);
  const escrowActions = detail.actions.filter(
    (action) =>
      action.action_type === 'ESCROW_LOCK' ||
      action.action_type === 'ESCROW_RELEASE' ||
      action.action_type === 'ESCROW_REFUND',
  );
  return <section aria-label="Stored Cardano Settlement" className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 text-sm text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
    <div>
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Stored escrow actions and settlements</h2>
      <p className="mt-1">Cardano testnet — test ADA has no monetary value. Buyer-controlled prototype escrow.</p>
      <p className="text-slate-600 dark:text-slate-400">Stored gateway data. Chain records have not been independently verified by this screen.</p>
    </div>
    <EscrowLifecycleTracker detail={detail} />
    {!hasLifecycleAmounts && <p className="text-slate-500 dark:text-slate-400">Locked amount and script address are not available in this summary.</p>}
    <CardanoEscrowCard
      procurementId={detail.procurement.id}
      controlsOnly
      initialLockActionId={detail.escrow_lifecycle?.lock_action_id ?? null}
      initialSettlementActionId={detail.escrow_lifecycle?.settlement_action_id ?? null}
    />
    <ProofDetailsPanel
      title="Proof details"
      subtitle="Stored action IDs, transaction hashes & UTxO references"
    >
      {escrowActions.length ? <ul className="list-disc space-y-1 pl-5 break-all text-xs">{escrowActions.map(action => <li key={action.id}>{action.action_type}: {action.status} — {action.id}</li>)}</ul> : <p className="text-xs">No stored actions available.</p>}
      {detail.settlements.length ? <ul className="list-disc space-y-1 pl-5 break-all text-xs">{detail.settlements.map(tx => <li key={tx.id}>
        {tx.kind}: {tx.status} — {tx.network === 'preprod' && tx.chain === 'cardano' && /^[0-9a-f]{64}$/.test(tx.tx_hash) ? <a className="font-medium text-indigo-700 dark:text-sky-400 underline" href={`https://preprod.cardanoscan.io/transaction/${tx.tx_hash}`} target="_blank" rel="noreferrer">View recorded transaction {tx.tx_hash}</a> : <span>Explorer link not available</span>}
        {tx.escrow_utxo_ref && <span> — Escrow output: {tx.escrow_utxo_ref}</span>}
      </li>)}</ul> : <p className="text-xs">No stored chain settlements available.</p>}
    </ProofDetailsPanel>
  </section>;
}

// Recorded Preprod evidence from Task T6.5 for Escrow B (post-deadline refund demonstration)
const ESCROW_B_DATA = {
  status: 'REFUNDED',
  locked_amount_tada: '5.000000',
  lock_tx_id: '6f4a08b0560b968f09c954fdc3a2a6620ef3569f237eaf91f28f7770b8e069cd',
  lock_explorer_url:
    'https://preprod.cardanoscan.io/transaction/6f4a08b0560b968f09c954fdc3a2a6620ef3569f237eaf91f28f7770b8e069cd',
  refund_tx_id: '150359ff81be188c48aeeefdc60ab8d81fc2c18d07a628e89f6244dfd2f619a3',
  refund_explorer_url:
    'https://preprod.cardanoscan.io/transaction/150359ff81be188c48aeeefdc60ab8d81fc2c18d07a628e89f6244dfd2f619a3',
};

export default function CardanoEscrowCard({
  cardano = defaultSettlement.cardano as CardanoEscrowItem,
  procurementId = defaultSettlement.procurement_id,
  isMockData = true,
  controlsOnly = false,
  initialLockActionId = null,
  initialSettlementActionId = null,
}: CardanoEscrowCardProps) {
  const lockActionInputId = useId();
  const ticketInputId = useId();
  const settleActionInputId = useId();

  const [activeTab, setActiveTab] = useState<'escrowA' | 'escrowB'>('escrowA');
  const [lockActionId, setLockActionId] = useState<string>(initialLockActionId ?? '');
  const [lockTicket, setLockTicket] = useState<string>('');
  const [settlementActionId, setSettlementActionId] = useState<string>(initialSettlementActionId ?? '');

  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [flowError, setFlowError] = useState<{ code: string; message: string } | null>(null);
  const [liveExecution, setLiveExecution] = useState<{
    kind: 'lock' | 'release' | 'refund';
    result: ExecuteActionResponse;
    walletAddress: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    try {
      const raw = window.sessionStorage.getItem(PENDING_ESCROW_SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<StoredApprovedLockSession>;
      if (typeof parsed.action_id === 'string') setLockActionId(parsed.action_id);
      if (typeof parsed.ticket === 'string') setLockTicket(parsed.ticket);
    } catch {
      // Ignore malformed sessionStorage entry.
    }
  }, []);

  const handleRunLockFlow = async () => {
    setBusyStep('Preparing unsigned ESCROW_LOCK, requesting CIP-30 signature, and executing...');
    setFlowError(null);
    const outcome = await runEscrowSignAndExecuteFlow({
      kind: 'lock',
      escrowId: procurementId,
      actionId: lockActionId,
      ticket: lockTicket,
    });
    setBusyStep(null);
    if (!outcome.ok) {
      setFlowError({ code: outcome.errorCode, message: outcome.errorMessage });
      return;
    }
    setLiveExecution({
      kind: 'lock',
      result: outcome.executed,
      walletAddress: outcome.walletAddress,
    });
  };

  const handleEvaluateSettlement = async (kind: 'release' | 'refund') => {
    if (!lockActionId.trim()) {
      setFlowError({
        code: 'LOCK_ACTION_ID_REQUIRED',
        message: 'Enter the succeeded ESCROW_LOCK action_id first so the gateway can copy its payload and salt (D46).',
      });
      return;
    }
    setBusyStep(`Evaluating ${kind === 'release' ? 'ESCROW_RELEASE' : 'ESCROW_REFUND'}...`);
    setFlowError(null);
    try {
      const evaluated = await postEvaluateEscrow({
        tool: kind === 'release' ? 'ESCROW_RELEASE' : 'ESCROW_REFUND',
        resource: `escrows/${procurementId}`,
        parameters: { action_id: lockActionId.trim() },
      });
      if (evaluated.decision === 'DENY' || !evaluated.action_id) {
        setFlowError({
          code: evaluated.reason_code ?? 'EVALUATE_DENIED',
          message: evaluated.message ?? 'Gateway denied settlement evaluation.',
        });
        return;
      }
      setSettlementActionId(evaluated.action_id);
    } catch (err: unknown) {
      const code =
        err !== null && typeof err === 'object' && 'code' in err
          ? String((err as { code: unknown }).code)
          : 'EVALUATE_FAILED';
      setFlowError({ code, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyStep(null);
    }
  };

  const handleRunSettlementFlow = async (kind: 'release' | 'refund') => {
    setBusyStep(
      `Preparing unsigned ${kind.toUpperCase()}, signing with CIP-30 wallet (never submitting from wallet), and calling execute...`
    );
    setFlowError(null);
    const outcome = await runEscrowSignAndExecuteFlow({
      kind,
      escrowId: procurementId,
      actionId: settlementActionId,
    });
    setBusyStep(null);
    if (!outcome.ok) {
      setFlowError({ code: outcome.errorCode, message: outcome.errorMessage });
      return;
    }
    setLiveExecution({
      kind,
      result: outcome.executed,
      walletAddress: outcome.walletAddress,
    });
  };

  const displayedLockTxId =
    liveExecution?.kind === 'lock' && liveExecution.result.external_ref
      ? liveExecution.result.external_ref
      : cardano.lock_tx_id;
  const displayedReleaseTxId =
    liveExecution?.kind === 'release' && liveExecution.result.external_ref
      ? liveExecution.result.external_ref
      : cardano.release_tx_id;

  const controls = (<div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4 text-xs dark:border-slate-800 dark:bg-slate-950/70">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
              Cardano Preprod Escrow Actions
            </h3>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">
              Sign each escrow step with your Lace CIP-30 wallet; the gateway inspects and submits to Cardano Preprod.
            </p>
          </div>
          <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
            lockActionId && lockTicket
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
              : lockActionId
                ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                : 'border-slate-300 bg-white text-slate-600'
          }`}>
            {lockActionId && lockTicket
              ? 'Approval & ticket ready'
              : lockActionId
                ? 'Escrow lock recorded'
                : 'Approve on Trust first'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunLockFlow}
            disabled={busyStep !== null}
            className="px-3.5 py-2 rounded-md bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50 dark:bg-orange-500 dark:text-slate-950 dark:hover:bg-orange-400"
          >
            1. Prepare, Sign &amp; Execute Lock
          </button>
          <button
            type="button"
            onClick={() => handleEvaluateSettlement('release')}
            disabled={busyStep !== null}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Evaluate Release Action
          </button>
          <button
            type="button"
            onClick={() => handleRunSettlementFlow('release')}
            disabled={busyStep !== null || !settlementActionId}
            className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
          >
            Sign &amp; Release
          </button>
          <button
            type="button"
            onClick={() => handleEvaluateSettlement('refund')}
            disabled={busyStep !== null}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Evaluate Refund Action
          </button>
          <button
            type="button"
            onClick={() => handleRunSettlementFlow('refund')}
            disabled={busyStep !== null || !settlementActionId}
            className="px-3.5 py-2 rounded-lg bg-brand text-white font-semibold hover:bg-brand-hover disabled:opacity-50"
          >
            Sign &amp; Refund
          </button>
        </div>

        <details className="rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
          <summary className="cursor-pointer text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200">
            Advanced IDs &amp; Execution Ticket {settlementActionId ? `(Release/Refund ID ready: ${settlementActionId.slice(0, 8)}…)` : ''}
          </summary>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label htmlFor={lockActionInputId} className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Lock Action ID (<code className="font-mono">ESCROW_LOCK</code>)
              </label>
              <input
                id={lockActionInputId}
                name="lock_action_id"
                type="text"
                value={lockActionId}
                onChange={(e) => setLockActionId(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Approved ESCROW_LOCK action UUID"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor={ticketInputId} className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Single-Use Execution Ticket
              </label>
              <input
                id={ticketInputId}
                name="execution_ticket"
                type="text"
                value={lockTicket}
                onChange={(e) => setLockTicket(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Ticket returned by POST /api/approvals"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={settleActionInputId} className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Evaluated Release / Refund Action ID
              </label>
              <input
                id={settleActionInputId}
                name="settlement_action_id"
                type="text"
                value={settlementActionId}
                onChange={(e) => setSettlementActionId(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Evaluated ESCROW_RELEASE or ESCROW_REFUND UUID"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </details>

        {busyStep && <p className="text-slate-600 font-medium">{busyStep}</p>}

        {flowError && (
          <div role="alert" className="p-3 rounded-lg border border-red-300 bg-red-50 text-red-900 space-y-0.5">
            <div className="font-bold">
              Escrow Action Refused — Code: <code className="font-mono">{flowError.code}</code>
            </div>
            <p className="text-red-800">{flowError.message}</p>
          </div>
        )}

        {liveExecution && (
          <div
            role="status"
            className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-950 space-y-1"
          >
            <div className="font-bold">
              Gateway Execute Outcome ({liveExecution.kind.toUpperCase()}): {liveExecution.result.status}
            </div>
            {liveExecution.result.external_ref && (
              <div className="font-mono break-all">
                Tx ID: {liveExecution.result.external_ref} ·{' '}
                <a
                  href={`https://preprod.cardanoscan.io/transaction/${liveExecution.result.external_ref}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold"
                >
                  Open Live Tx on CardanoScan
                </a>
              </div>
            )}
          </div>
        )}
      </div>);
  if (controlsOnly) return controls;

  return (
    <div className="rounded-lg border border-border bg-card p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-blue-500" />
            <h2 className="text-base font-semibold text-foreground">Cardano Preprod Escrow Settlement</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Buyer-controlled prototype Aiken validator enforcing release and post-deadline refund on Cardano Preprod.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {liveExecution ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">
              LIVE GATEWAY EXECUTION ({liveExecution.result.status})
            </span>
          ) : isMockData ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300">
              MOCK SETTLEMENT FIXTURE (T6.4 / T6.5 RECORDED TXS)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">
              CARDANO PREPROD TESTNET
            </span>
          )}
        </div>
      </div>

      {/* Fallback Badge per Blueprint §13 */}
      <div>
        <FallbackBadge chain="cardano" level={cardano.level} className="w-full" />
      </div>

      {/* Persistent Warnings (Blueprint §13 — Test ADA has no monetary value; no conversion) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3 rounded-lg border border-purple-500/20 bg-purple-500/5 text-purple-700 text-xs flex items-center gap-2">
          <svg aria-hidden="true" className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="font-medium">{REQUIRED_PERSISTENT_LABELS.testnetAda}</span>
        </div>
        <div className="p-3 rounded-lg border border-blue-500/20 bg-blue-500/5 text-blue-700 text-xs flex items-center gap-2">
          <svg aria-hidden="true" className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="font-medium">{REQUIRED_PERSISTENT_LABELS.simulatedBudget}</span>
        </div>
      </div>

      {controls}

      {/* Script Details */}
      <div className="bg-muted/30 p-3.5 rounded-lg border border-border text-xs font-mono">
        <span className="text-muted-foreground block text-[11px] mb-1">Aiken Validator Script Address (Preprod):</span>
        <span className="text-foreground break-all select-all block">{cardano.script_address}</span>
      </div>

      {/* Escrow Tabs (Escrow A vs Escrow B) */}
      <div className="space-y-4">
        <div className="flex border-b border-border">
          <button
            type="button"
            onClick={() => setActiveTab('escrowA')}
            className={`px-4 py-2 text-xs font-semibold transition-colors border-b-2 -mb-px flex items-center gap-2 ${
              activeTab === 'escrowA'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Escrow A (Purchase Release)</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-600">
              {cardano.status}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('escrowB')}
            className={`px-4 py-2 text-xs font-semibold transition-colors border-b-2 -mb-px flex items-center gap-2 ${
              activeTab === 'escrowB'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Escrow B (Refund Evidence — T6.5)</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-500/10 text-blue-600">
              REFUNDED
            </span>
          </button>
        </div>

        {/* Tab 1: Escrow A (Purchase Release) */}
        {activeTab === 'escrowA' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-muted/20 border border-border">
                <span className="text-muted-foreground block text-[11px] mb-1">Locked Testnet Amount:</span>
                <span className="text-lg font-mono font-bold text-foreground">
                  {cardano.locked_amount_tada} tADA
                </span>
              </div>
              <div className="p-3 rounded-lg bg-muted/20 border border-border">
                <span className="text-muted-foreground block text-[11px] mb-1">Escrow Outcome:</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                  {cardano.status}
                </span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {/* Lock Tx */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    Escrow A Lock Transaction
                  </span>
                  <span className="font-mono text-[11px] text-foreground break-all block">
                    {displayedLockTxId}
                  </span>
                </div>
                <a
                  href={`https://preprod.cardanoscan.io/transaction/${displayedLockTxId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View on CardanoScan: Escrow A Lock Transaction"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </div>

              {/* Release Tx */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    Escrow A Release Transaction (Buyer Signed)
                  </span>
                  <span className="font-mono text-[11px] text-foreground break-all block">
                    {displayedReleaseTxId}
                  </span>
                </div>
                <a
                  href={`https://preprod.cardanoscan.io/transaction/${displayedReleaseTxId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View on CardanoScan: Escrow A Release Transaction"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Escrow B (Refund Demo) */}
        {activeTab === 'escrowB' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-muted/20 border border-border">
                <span className="text-muted-foreground block text-[11px] mb-1">Escrow B Locked:</span>
                <span className="text-lg font-mono font-bold text-foreground">
                  {ESCROW_B_DATA.locked_amount_tada} tADA
                </span>
              </div>
              <div className="p-3 rounded-lg bg-muted/20 border border-border">
                <span className="text-muted-foreground block text-[11px] mb-1">Enforced Condition:</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-blue-500/10 text-blue-600 border border-blue-500/20">
                  {ESCROW_B_DATA.status} (Post-Deadline Preprod Evidence — T6.5)
                </span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {/* Lock Tx */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    Escrow B Lock Tx (Short Deadline UTxO)
                  </span>
                  <span className="font-mono text-[11px] text-foreground break-all block">
                    {ESCROW_B_DATA.lock_tx_id}
                  </span>
                </div>
                <a
                  href={ESCROW_B_DATA.lock_explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View on CardanoScan: Escrow B Lock Transaction"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </div>

              {/* Refund Tx */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    Escrow B Refund Tx (Post-Deadline Spend)
                  </span>
                  <span className="font-mono text-[11px] text-foreground break-all block">
                    {ESCROW_B_DATA.refund_tx_id}
                  </span>
                </div>
                <a
                  href={ESCROW_B_DATA.refund_explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View on CardanoScan: Escrow B Refund Transaction"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Trust Claim Boundary (Blueprint §6.7) */}
      <div className="p-3.5 rounded-lg border border-border bg-muted/30 text-xs space-y-1.5">
        <div className="font-semibold text-foreground flex items-center gap-1.5">
          <svg aria-hidden="true" className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Prototype Escrow Framing (Blueprint §6.7):
        </div>
        <p className="text-muted-foreground text-[11px]">
          This Aiken validator demonstrates <strong>buyer-controlled prototype</strong> escrow on Cardano Preprod testnet. Physical delivery, third-party arbitration, and real-money LKR settlement are outside prototype scope.
        </p>
      </div>
    </div>
  );
}
