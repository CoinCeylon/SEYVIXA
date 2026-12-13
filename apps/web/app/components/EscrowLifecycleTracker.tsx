'use client';

import React, { useState } from 'react';
import type {
  EscrowLifecycleState,
  EscrowLifecycleSummary,
  ProcurementDetailResponse,
} from '@seyvixa/shared';
import { postEscrowReconcile } from '../../lib/dv3-flows';

interface EscrowLifecycleTrackerProps {
  detail: ProcurementDetailResponse;
  onReconciled?: () => void;
}

const LIFECYCLE_STEPS: Array<{ state: EscrowLifecycleState; label: string }> = [
  { state: 'AWAITING_WALLET_CONNECTION', label: 'Awaiting wallet connection' },
  { state: 'AWAITING_BUYER_AUTHORIZATION', label: 'Awaiting buyer authorization' },
  { state: 'TRANSACTION_SUBMITTED', label: 'Transaction submitted' },
  { state: 'AWAITING_BLOCKCHAIN_CONFIRMATION', label: 'Awaiting blockchain confirmation' },
  { state: 'ESCROW_LOCKED', label: 'Escrow locked' },
  { state: 'AWAITING_RELEASE_AUTHORIZATION', label: 'Awaiting release authorization' },
  { state: 'RELEASED', label: 'Released' },
  { state: 'REFUNDED', label: 'Refunded' },
  { state: 'FAILED', label: 'Failed' },
];

function fallbackLifecycleFromDetail(detail: ProcurementDetailResponse): EscrowLifecycleSummary {
  const lockAction = detail.actions.find((a) => a.action_type === 'ESCROW_LOCK');
  const settlementAction = detail.actions.find(
    (a) => a.action_type === 'ESCROW_RELEASE' || a.action_type === 'ESCROW_REFUND',
  );
  const lockTx = detail.settlements.find((s) => s.kind === 'ESCROW_LOCK');
  const settleTx = detail.settlements.find((s) => s.kind === 'ESCROW_RELEASE' || s.kind === 'ESCROW_REFUND');
  const lockHash = lockTx?.tx_hash && /^[0-9a-f]{64}$/.test(lockTx.tx_hash) ? lockTx.tx_hash : null;
  const settleHash = settleTx?.tx_hash && /^[0-9a-f]{64}$/.test(settleTx.tx_hash) ? settleTx.tx_hash : null;

  let state: EscrowLifecycleState = 'AWAITING_BUYER_AUTHORIZATION';
  let verifiedOnChain = false;
  if (settlementAction?.status === 'SUCCEEDED' && settleTx?.status === 'CONFIRMED') {
    state = settlementAction.action_type === 'ESCROW_REFUND' ? 'REFUNDED' : 'RELEASED';
    verifiedOnChain = true;
  } else if (settlementAction?.status === 'UNKNOWN' || lockAction?.status === 'UNKNOWN') {
    state = 'AWAITING_BLOCKCHAIN_CONFIRMATION';
  } else if (settlementAction?.status === 'EXECUTING' || lockAction?.status === 'EXECUTING') {
    state = 'TRANSACTION_SUBMITTED';
  } else if (settlementAction?.status === 'FAILED' || lockAction?.status === 'FAILED') {
    state = 'FAILED';
  } else if (settlementAction) {
    state = 'AWAITING_RELEASE_AUTHORIZATION';
  } else if (lockAction?.status === 'SUCCEEDED' && lockTx?.status === 'CONFIRMED') {
    state = 'ESCROW_LOCKED';
    verifiedOnChain = true;
  }

  return {
    procurement_id: detail.procurement.id,
    state,
    network: 'preprod',
    script_address: null,
    locked_amount_tada: null,
    buyer_address: null,
    supplier_payee_address: null,
    lock_action_id: lockAction?.id ?? null,
    lock_tx_hash: lockHash,
    lock_explorer_url: lockHash ? `https://preprod.cardanoscan.io/transaction/${lockHash}` : null,
    lock_utxo_ref: lockTx?.escrow_utxo_ref ?? null,
    settlement_action_id: settlementAction?.id ?? null,
    settlement_kind: settlementAction
      ? (settlementAction.action_type as 'ESCROW_RELEASE' | 'ESCROW_REFUND')
      : null,
    settlement_tx_hash: settleHash,
    settlement_explorer_url: settleHash ? `https://preprod.cardanoscan.io/transaction/${settleHash}` : null,
    confirmations: null,
    block_height: null,
    verified_on_chain: verifiedOnChain,
    reconciled_at: null,
    failure_reason: state === 'FAILED' ? 'Escrow transaction failed or expired before on-chain confirmation.' : null,
  };
}

function stateBadgeTone(state: EscrowLifecycleState): string {
  if (state === 'RELEASED' || state === 'REFUNDED') return 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200';
  if (state === 'ESCROW_LOCKED') return 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-200';
  if (state === 'FAILED') return 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200';
  if (state === 'TRANSACTION_SUBMITTED' || state === 'AWAITING_BLOCKCHAIN_CONFIRMATION') {
    return 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200';
  }
  return 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200';
}

export default function EscrowLifecycleTracker({ detail, onReconciled }: EscrowLifecycleTrackerProps) {
  const [liveLifecycle, setLiveLifecycle] = useState<EscrowLifecycleSummary | null>(detail.escrow_lifecycle ?? null);
  const [isReconciling, setIsReconciling] = useState(false);
  const [reconcileNotice, setReconcileNotice] = useState<string | null>(null);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  const lifecycle = liveLifecycle ?? detail.escrow_lifecycle ?? fallbackLifecycleFromDetail(detail);
  const activeIndex = LIFECYCLE_STEPS.findIndex((s) => s.state === lifecycle.state);

  const handleReconcile = async () => {
    setIsReconciling(true);
    setReconcileError(null);
    setReconcileNotice(null);
    try {
      const res = await postEscrowReconcile(detail.procurement.id);
      setLiveLifecycle(res.lifecycle);
      setReconcileNotice(
        `Reconciled against Cardano Preprod: state is ${res.lifecycle.state} (${res.reconciled_count} action transition(s) updated).`,
      );
      onReconciled?.();
    } catch (err: unknown) {
      setReconcileError(err instanceof Error ? err.message : 'Unable to reconcile with Cardano Preprod.');
    } finally {
      setIsReconciling(false);
    }
  };

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const shortHash = (val: string, start = 14, end = 8) =>
    val.length > start + end + 3 ? `${val.slice(0, start)}…${val.slice(-end)}` : val;
  const copyVal = (key: string, val: string) => {
    try {
      void navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const renderCopyable = (key: string, val: string | null | undefined, emptyLabel: string, href?: string | null) => {
    if (!val) return <span className="text-slate-500 dark:text-slate-400">{emptyLabel}</span>;
    return (
      <span className="inline-flex items-center gap-1.5 max-w-full">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={val}
            className="font-medium text-indigo-700 underline hover:text-indigo-900 dark:text-sky-400 dark:hover:text-sky-300"
          >
            {shortHash(val)}
          </a>
        ) : (
          <span title={val}>{shortHash(val)}</span>
        )}
        <button
          type="button"
          onClick={() => copyVal(key, val)}
          aria-label={`Copy ${key}`}
          className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-sans font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          {copiedKey === key ? 'Copied' : 'Copy'}
        </button>
      </span>
    );
  };

  return (
    <div className="rounded-lg border border-indigo-200 bg-slate-50/80 p-4 space-y-4 text-xs dark:border-slate-800 dark:bg-slate-900/70">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Cardano Preprod Escrow Lifecycle</h3>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            Wallet signature alone is never proof of completed settlement. Only Cardano Preprod on-chain confirmation advances escrow to Locked, Released, or Refunded.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${stateBadgeTone(lifecycle.state)}`}>
            {LIFECYCLE_STEPS[activeIndex]?.label ?? lifecycle.state}
          </span>
          <span className="inline-flex rounded-full border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            Network: {lifecycle.network.toUpperCase()}
          </span>
          <button
            type="button"
            onClick={handleReconcile}
            disabled={isReconciling}
            className="inline-flex min-h-8 items-center rounded border border-indigo-300 bg-white px-3 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/60 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
          >
            {isReconciling ? 'Reconciling…' : 'Reconcile with Preprod'}
          </button>
        </div>
      </div>

      {isReconciling && (
        <progress aria-label="Reconciling escrow status with Cardano Preprod" className="h-1.5 w-full accent-indigo-600" />
      )}
      {reconcileNotice && (
        <div role="status" aria-live="polite" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
          {reconcileNotice}
        </div>
      )}
      {reconcileError && (
        <div role="alert" className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
          {reconcileError}
        </div>
      )}

      {/* 9-State Ordered Lifecycle Strip */}
      <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 lg:grid-cols-3" aria-label="Escrow lifecycle stages">
        {LIFECYCLE_STEPS.map((step, idx) => {
          const isCurrent = step.state === lifecycle.state;
          const isCompleted =
            !isCurrent &&
            lifecycle.state !== 'FAILED' &&
            idx < activeIndex &&
            !(lifecycle.state === 'REFUNDED' && step.state === 'RELEASED');
          return (
            <li
              key={step.state}
              aria-current={isCurrent ? 'step' : undefined}
              className={`rounded border px-2.5 py-1.5 text-[11px] ${
                isCurrent
                  ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-950 dark:border-indigo-400 dark:bg-indigo-950/80 dark:text-indigo-100'
                  : isCompleted
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-slate-200 bg-white text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400'
              }`}
            >
              <span className="font-mono text-[10px] mr-1">{idx + 1}.</span>
              {step.label}
            </li>
          );
        })}
      </ol>

      {/* Authoritative On-Chain Details */}
      <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950/80">
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Escrow Amount (Test ADA only)</dt>
          <dd className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {lifecycle.locked_amount_tada ? `${lifecycle.locked_amount_tada} tADA` : 'Awaiting evaluation'}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">On-Chain Confirmation</dt>
          <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">
            {lifecycle.verified_on_chain || lifecycle.lock_utxo_ref ? 'Confirmed on Preprod' : 'Not yet confirmed on-chain'}
            {lifecycle.confirmations !== null ? ` · ${lifecycle.confirmations} confirmation(s)` : ''}
            {lifecycle.block_height !== null ? ` · Block ${lifecycle.block_height}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Validator Script Address</dt>
          <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
            {renderCopyable('script', lifecycle.script_address, 'Not configured')}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Escrow UTxO Reference</dt>
          <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
            {renderCopyable('utxo', lifecycle.lock_utxo_ref, 'Pending lock confirmation')}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Buyer Address</dt>
          <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
            {renderCopyable('buyer', lifecycle.buyer_address, 'Wallet not registered yet')}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Supplier Payee Address</dt>
          <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
            {renderCopyable('supplier', lifecycle.supplier_payee_address, 'Awaiting bound quotation')}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Lock Transaction Hash</dt>
          <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
            {renderCopyable('lock_tx', lifecycle.lock_tx_hash, 'Not submitted yet', lifecycle.lock_explorer_url)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {lifecycle.settlement_kind === 'ESCROW_REFUND' ? 'Refund Transaction Hash' : 'Release Transaction Hash'}
          </dt>
          <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
            {renderCopyable('settle_tx', lifecycle.settlement_tx_hash, 'Not submitted yet', lifecycle.settlement_explorer_url)}
          </dd>
        </div>
      </dl>

      {lifecycle.failure_reason && (
        <div role="alert" className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
          <strong>Failure reason:</strong> {lifecycle.failure_reason}
        </div>
      )}
    </div>
  );
}
