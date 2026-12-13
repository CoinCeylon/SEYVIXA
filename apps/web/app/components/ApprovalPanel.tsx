'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import defaultAction from '../../mocks/action.json';
import { formatLkr } from '../../lib/format';
import {
  PENDING_ESCROW_SESSION_KEY,
  REQUIRED_PERSISTENT_LABELS,
  buildCanonicalApprovalMessage,
  computeBrowserActionHashHex,
  deriveApprovalPanelViewModel,
  postEvaluateEscrow,
  runApprovalSigningFlow,
  type ApprovalPanelPhase,
  type StoredApprovedLockSession,
} from '../../lib/dv3-flows';
import { connectWallet, getAddress, WalletError } from '../../lib/wallet';
import { ProofDetailsPanel } from './ui/Primitives';

export interface ActionItem {
  procurement_id: string;
  owner_id: string;
  supplier_id: string;
  payee_address: string;
  items: Array<{
    description: string;
    quantity: number;
  }>;
  total_lkr: string;
  settlement_asset: string;
  escrow_amount_tada: string;
  escrow_script_address: string;
  refund_deadline: string;
  expiry: string;
  nonce: string;
}

export interface QuoteChoice {
  readonly id: string;
  readonly supplier_id: string;
  readonly amount: string;
  readonly quote_data: unknown;
}

export interface ApprovalPanelProps {
  action?: ActionItem;
  /** Live procurement ID from GET /api/procurements/:id so evaluation never sends mock action.json's ID. */
  procurementId?: string;
  /** Live quotes list so the owner can choose any quotation rather than hardcoded quotes[0]. */
  quotes?: ReadonlyArray<QuoteChoice>;
  /** Optional QuoteShield authenticity binding for the selected quote (AQT5). */
  selectedQuoteBinding?: { readonly revision_number: number; readonly quote_hash: string; readonly cryptographic_verified: boolean } | null;
  /** Callback when the owner changes the selected quotation in the UI. */
  onSelectQuoteId?: (quoteId: string) => void;
  /** Callback when gateway evaluation produces an action_id. */
  onEvaluatedActionId?: (actionId: string) => void;
  /** Optional server-evaluated action_id (from POST /api/actions/evaluate). */
  initialActionId?: string;
  /** Optional server-computed SHA-256 action_hash (from POST /api/actions/evaluate). */
  serverActionHash?: string;
  /** Currently selected quote_id from GET /api/procurements/:id to allow evaluating ESCROW_LOCK live. */
  quoteId?: string;
  /** True when Screen 2 is displaying mock data rather than live gateway state. */
  isMockSource?: boolean;
  /** Initial phase override (supports loading skeleton and deterministic component tests). */
  isLoading?: boolean;
  initialPhase?: ApprovalPanelPhase;
  initialErrorCode?: string;
  initialErrorMessage?: string;
  initialApprovedSession?: StoredApprovedLockSession;
}

const DEFAULT_MOCK_ACTION_ID = '90000000-0000-4000-8000-000000000001';

export default function ApprovalPanel({
  action: actionProp,
  procurementId,
  quotes,
  selectedQuoteBinding,
  onSelectQuoteId,
  onEvaluatedActionId,
  initialActionId,
  serverActionHash,
  quoteId,
  isMockSource = true,
  isLoading = false,
  initialPhase,
  initialErrorCode,
  initialErrorMessage,
  initialApprovedSession,
}: ApprovalPanelProps) {
  const hasExplicitActionProp = actionProp !== undefined;
  const action = actionProp ?? (defaultAction as ActionItem);
  const actionIdInputId = useId();
  const quoteSelectId = useId();

  const [phase, setPhase] = useState<ApprovalPanelPhase>(
    initialPhase ?? (isLoading ? 'loading' : 'ready')
  );
  const [actionId, setActionId] = useState<string>(initialActionId ?? (isMockSource ? DEFAULT_MOCK_ACTION_ID : ''));
  const [computedHash, setComputedHash] = useState<string>(serverActionHash ?? '');
  const [evaluatedNonce, setEvaluatedNonce] = useState<string | null>(null);
  const [evaluatedExpiresAt, setEvaluatedExpiresAt] = useState<string | null>(null);
  const [isEvaluatedLive, setIsEvaluatedLive] = useState<boolean>(Boolean(serverActionHash || initialActionId));
  const [isActionMock, setIsActionMock] = useState<boolean>(
    serverActionHash === undefined && (isMockSource || hasExplicitActionProp)
  );

  const [walletAddress, setWalletAddress] = useState<string | null>(
    initialApprovedSession?.wallet_address ?? null
  );
  const [walletStatusNote, setWalletStatusNote] = useState<string>(
    'Not connected (wallet registration is a one-time server setup script — no registration screen).'
  );

  const [errorCode, setErrorCode] = useState<string | null>(initialErrorCode ?? null);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialErrorMessage ?? null);
  const [approvedSession, setApprovedSession] = useState<StoredApprovedLockSession | null>(
    initialApprovedSession ?? null
  );
  const [signatureHex, setSignatureHex] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);

  useEffect(() => {
    if (isLoading) {
      setPhase('loading');
      return;
    }
    setPhase((prev) => (prev === 'loading' ? 'ready' : prev));
  }, [isLoading]);

  // Compute genuine SHA-256 over RFC 8785 canonical JSON ONLY in mock mode or when an explicit action prop is provided.
  // In live gateway mode without an evaluated action, never compute a hash over expired mock `action.json`.
  useEffect(() => {
    if (serverActionHash) {
      setComputedHash(serverActionHash.toLowerCase());
      setIsActionMock(false);
      setIsEvaluatedLive(true);
      return;
    }
    if (!isMockSource && !hasExplicitActionProp) {
      if (!isEvaluatedLive) {
        setComputedHash('');
      }
      setIsActionMock(false);
      return;
    }
    let cancelled = false;
    computeBrowserActionHashHex(action as unknown as Record<string, unknown>)
      .then((hex) => {
        if (!cancelled) {
          setComputedHash(hex);
          setIsActionMock(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setComputedHash('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [action, serverActionHash, isMockSource, hasExplicitActionProp, isEvaluatedLive]);

  useEffect(() => {
    if (walletAddress) return;
    let active = true;
    const cardano = (window as unknown as {
      cardano?: Record<string, { isEnabled?: () => Promise<boolean> } | undefined>;
    }).cardano;
    if (!cardano) return;
    const restore = async () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem('seyvixa-wallet-provider');
      } catch {
        // ignore
      }
      const candidates: Array<'lace' | 'eternl'> =
        saved === 'eternl' ? ['eternl', 'lace'] : ['lace', 'eternl'];
      for (const name of candidates) {
        const provider = cardano[name];
        if (!provider) continue;
        try {
          const enabled = provider.isEnabled ? await provider.isEnabled() : false;
          if (enabled || saved === name) {
            await connectWallet(name);
            const addr = await getAddress();
            if (active) setWalletAddress(addr);
            return;
          }
        } catch {
          // ignore if locked or not on testnet
        }
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, [walletAddress]);

  const effectiveProcurementId = procurementId || action.procurement_id;
  const selectedQuote = useMemo(
    () => (quotes ?? []).find((q) => q.id === quoteId) ?? (quotes && quotes.length > 0 ? quotes[0] : undefined),
    [quotes, quoteId],
  );
  const showLiveUnevaluatedPrompt = !isMockSource && !hasExplicitActionProp && !isEvaluatedLive && !serverActionHash;

  const canonicalMessagePreview = useMemo(() => {
    if (!computedHash || computedHash.length !== 64) return '';
    if (!isMockSource && !hasExplicitActionProp) return '';
    try {
      return buildCanonicalApprovalMessage({
        action_hash: computedHash,
        nonce: action.nonce,
        expires_at: action.expiry,
      });
    } catch {
      return '';
    }
  }, [computedHash, action.nonce, action.expiry, isMockSource, hasExplicitActionProp]);

  const handleConnectWallet = async () => {
    setErrorCode(null);
    setErrorMessage(null);
    try {
      const handle = await connectWallet();
      const addr = await getAddress(handle);
      setWalletAddress(addr);
      setWalletStatusNote(`Connected on Cardano Preprod (${handle.walletId})`);
    } catch (err: unknown) {
      if (err instanceof WalletError) {
        setPhase('rejected');
        setErrorCode(err.code);
        setErrorMessage(err.message);
      } else {
        setPhase('rejected');
        setErrorCode('WALLET_CONNECT_FAILED');
        setErrorMessage(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleEvaluateLockFromQuote = async () => {
    if (!quoteId || !effectiveProcurementId) return;
    setIsEvaluating(true);
    setErrorCode(null);
    setErrorMessage(null);
    try {
      const res = await postEvaluateEscrow({
        tool: 'ESCROW_LOCK',
        resource: `escrows/${effectiveProcurementId}`,
        parameters: {
          procurement_id: effectiveProcurementId,
          quote_id: quoteId,
          ...(selectedQuoteBinding?.cryptographic_verified
            ? {
                quote_revision: selectedQuoteBinding.revision_number,
                quote_hash: selectedQuoteBinding.quote_hash,
              }
            : {}),
        },
      });
      if (res.decision === 'DENY') {
        setPhase('rejected');
        setErrorCode(res.reason_code ?? 'EVALUATE_DENIED');
        setErrorMessage(res.message ?? 'Gateway denied ESCROW_LOCK evaluation.');
        return;
      }
      if (res.action_id && res.action_hash) {
        setActionId(res.action_id);
        setComputedHash(res.action_hash);
        setEvaluatedNonce(res.approval_nonce ?? null);
        setEvaluatedExpiresAt(res.approval_expires_at ?? null);
        setIsEvaluatedLive(true);
        setIsActionMock(false);
        setPhase('ready');
        onEvaluatedActionId?.(res.action_id);
      }
    } catch (err: unknown) {
      const code =
        err !== null && typeof err === 'object' && 'code' in err
          ? String((err as { code: unknown }).code)
          : 'EVALUATE_FAILED';
      const msg = err instanceof Error ? err.message : String(err);
      setPhase('rejected');
      setErrorCode(code);
      setErrorMessage(msg);
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleSignAndApprove = async () => {
    setPhase('signing');
    setErrorCode(null);
    setErrorMessage(null);

    const outcome = await runApprovalSigningFlow({
      actionId,
      actionHash: computedHash,
      nonce: evaluatedNonce ?? action.nonce,
      expiresAt: evaluatedExpiresAt ?? action.expiry,
    });

    if (outcome.phase === 'rejected') {
      if (outcome.walletAddress) setWalletAddress(outcome.walletAddress);
      setErrorCode(outcome.errorCode);
      setErrorMessage(outcome.errorMessage);
      setPhase('rejected');
      return;
    }

    setWalletAddress(outcome.walletAddress);
    setSignatureHex(outcome.signature);
    const sessionRecord: StoredApprovedLockSession = {
      action_id: outcome.response.action_id,
      procurement_id: effectiveProcurementId,
      action_hash: outcome.response.action_hash,
      ticket: outcome.response.ticket,
      ticket_expires_at: outcome.response.ticket_expires_at,
      wallet_address: outcome.walletAddress,
    };
    setApprovedSession(sessionRecord);
    if (typeof window !== 'undefined' && window.sessionStorage) {
      try {
        window.sessionStorage.setItem(PENDING_ESCROW_SESSION_KEY, JSON.stringify(sessionRecord));
      } catch {
        // Ignore storage quota errors in restricted browsing contexts.
      }
    }
    setPhase('approved');
  };

  const handleCopyHash = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard && computedHash) {
      void navigator.clipboard.writeText(computedHash);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const viewModel = deriveApprovalPanelViewModel({
    phase,
    computedHash,
    errorCode,
    hasApprovedSession: approvedSession !== null,
  });

  if (viewModel.showSkeleton) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 space-y-4">
        <div className="h-6 w-64 rounded bg-slate-200 animate-pulse" />
        <div className="h-4 w-96 rounded bg-slate-100 animate-pulse" />
        <div className="h-28 w-full rounded bg-slate-100 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border border-l-4 border-l-warn bg-card p-6">
      {/* Header & Phase Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-amber-500" />
            <h2 className="text-base font-semibold text-foreground">Purchase Approval Required</h2>
            {isActionMock && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                MOCK ACTION FIXTURE
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Owner CIP-30 message signature binds this exact stored action before preparing the buyer-controlled prototype escrow.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {phase === 'approved' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">
              <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              {viewModel.headerBadgeText}
            </span>
          ) : phase === 'rejected' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-500/10 text-red-600 border border-red-500/30">
              {viewModel.headerBadgeText}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-600 border border-amber-500/30">
              {viewModel.headerBadgeText}
            </span>
          )}
        </div>
      </div>

      {/* Persistent Scope Labels (Blueprint §13 — No conversion!) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div className="p-3 rounded-lg border border-blue-500/20 bg-blue-500/5 text-blue-700 text-xs flex items-center gap-2">
          <svg aria-hidden="true" className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="font-medium">{REQUIRED_PERSISTENT_LABELS.simulatedBudget}</span>
        </div>
        <div className="p-3 rounded-lg border border-purple-500/20 bg-purple-500/5 text-purple-700 text-xs flex items-center gap-2">
          <svg aria-hidden="true" className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="font-medium">
            {REQUIRED_PERSISTENT_LABELS.testnetAda} ({REQUIRED_PERSISTENT_LABELS.buyerControlledPrototype})
          </span>
        </div>
      </div>

      {/* Wallet Connection & Quote Evaluation Controls */}
      <div className="mb-6 p-3.5 rounded-lg border border-border bg-muted/20 space-y-3 text-xs">
        {!isMockSource && quotes && quotes.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 border-b border-border pb-3">
            <div className="flex-1">
              <label htmlFor={quoteSelectId} className="block text-xs font-semibold text-foreground mb-1">
                Supplier Quotation for <code className="font-mono">ESCROW_LOCK</code>
              </label>
              <select
                id={quoteSelectId}
                value={quoteId ?? selectedQuote?.id ?? ''}
                onChange={(e) => onSelectQuoteId?.(e.target.value)}
                disabled={isEvaluating || phase === 'signing' || phase === 'approved'}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
              >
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
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <span className="font-semibold text-foreground block">Owner CIP-30 Wallet (Preprod Testnet):</span>
            {walletAddress ? (
              <span className="font-mono text-foreground break-all block">{walletAddress}</span>
            ) : (
              <span className="text-muted-foreground block">{walletStatusNote}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {quoteId && !isMockSource && (
              <button
                type="button"
                onClick={handleEvaluateLockFromQuote}
                disabled={isEvaluating || phase === 'signing'}
                className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-50 disabled:opacity-50"
              >
                {isEvaluating ? 'Evaluating ESCROW_LOCK...' : 'Evaluate ESCROW_LOCK from Quote'}
              </button>
            )}
            <button
              type="button"
              onClick={handleConnectWallet}
              disabled={phase === 'signing'}
              className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              {walletAddress ? 'Reconnect Wallet' : 'Connect CIP-30 Wallet'}
            </button>
          </div>
        </div>
      </div>

      {/* Action ID Binding Input (for live evaluated action_id) */}
      <div className="mb-6">
        <label htmlFor={actionIdInputId} className="block text-xs font-semibold text-foreground mb-1">
          Evaluated Action ID (for <code className="font-mono">POST /api/approvals</code>)
        </label>
        <input
          id={actionIdInputId}
          name="action_id"
          type="text"
          value={actionId}
          onChange={(e) => {
            setActionId(e.target.value);
            if (phase === 'rejected') {
              setErrorCode(null);
              setErrorMessage(null);
              setPhase('ready');
            }
          }}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={viewModel.actionInputDisabled}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60"
        />
      </div>

      {showLiveUnevaluatedPrompt ? (
        <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
          {selectedQuote ? (
            <>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 uppercase tracking-wider">
                  Live Quote Ready for Gateway Evaluation
                </h3>
                <p className="text-xs text-slate-600">
                  No stored action has been evaluated yet for procurement{' '}
                  <code className="font-mono">{effectiveProcurementId}</code>. Click{' '}
                  <strong>Evaluate ESCROW_LOCK from Quote</strong> above to create an authoritative gateway action before signing with your CIP-30 wallet.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <span className="text-slate-500 block mb-1">Procurement ID</span>
                  <span className="font-mono text-slate-900 break-all">{effectiveProcurementId}</span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <span className="text-slate-500 block mb-1">Selected Quote ID</span>
                  <span className="font-mono text-slate-900 break-all">{selectedQuote.id}</span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <span className="text-slate-500 block mb-1">Supplier ID</span>
                  <span className="font-mono text-slate-900 break-all">{selectedQuote.supplier_id}</span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <span className="text-slate-500 block mb-1">Quoted Simulated LKR</span>
                  <span className="font-mono font-semibold text-slate-900">{formatLkr(selectedQuote.amount)}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 uppercase tracking-wider">
                  No Supplier Quotations Submitted Yet
                </h3>
                <p className="text-xs text-slate-600">
                  Procurement <code className="font-mono">{effectiveProcurementId}</code> has no supplier quotations yet.
                  Submit at least one supplier quotation first before evaluating an escrow lock.
                </p>
              </div>
              <a
                href="/ai/quoteshield"
                className="inline-flex shrink-0 items-center justify-center rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Submit Quotation in QuoteShield →
              </a>
            </div>
          )}
        </div>
      ) : !isMockSource && !hasExplicitActionProp ? (
        <div className="space-y-4 mb-6">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
            Live Gateway Evaluated Action Specification
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-muted/40 p-3 rounded-lg border border-border">
              <span className="text-xs text-muted-foreground block mb-1">Procurement ID</span>
              <span className="text-xs font-mono font-medium text-foreground break-all block">
                {effectiveProcurementId}
              </span>
            </div>
            <div className="bg-muted/40 p-3 rounded-lg border border-border">
              <span className="text-xs text-muted-foreground block mb-1">Selected Quote ID</span>
              <span className="text-xs font-mono font-medium text-foreground break-all block">
                {selectedQuote?.id ?? quoteId ?? 'Gateway action'}
              </span>
            </div>
            <div className="bg-muted/40 p-3 rounded-lg border border-border">
              <span className="text-xs text-muted-foreground block mb-1">Supplier ID</span>
              <span className="text-xs font-mono font-medium text-foreground break-all block">
                {selectedQuote?.supplier_id ?? 'Authoritative gateway record'}
              </span>
            </div>
            <div className="bg-muted/40 p-3 rounded-lg border border-border">
              <span className="text-xs text-muted-foreground block mb-1">Quoted Simulated LKR</span>
              <span className="text-xs font-mono font-semibold text-foreground break-all block">
                {selectedQuote ? formatLkr(selectedQuote.amount) : 'Per gateway record'}
              </span>
            </div>
          </div>
          <ProofDetailsPanel
            title="Proof details"
            subtitle="Gateway-computed canonical SHA-256 action hash"
          >
            <div className="bg-background rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Gateway-Computed Canonical Action Hash (SHA-256)
                </span>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors font-mono"
                >
                  {copied ? 'Copied!' : 'Copy Hash'}
                </button>
              </div>
              <div className="p-3 bg-muted/60 rounded border border-border font-mono text-xs text-foreground break-all select-all">
                {computedHash}
              </div>
            </div>
          </ProofDetailsPanel>
        </div>
      ) : (
      /* Exact Stored Action Details (Mock Fixture or Explicit Action Prop) */
      <div className="space-y-4 mb-6">
        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Stored Action Specification</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Procurement ID</span>
            <span className="text-xs font-mono font-medium text-foreground break-all block">
              {action.procurement_id}
            </span>
          </div>
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Supplier ID</span>
            <span className="text-xs font-mono font-medium text-foreground break-all block">
              {action.supplier_id}
            </span>
          </div>
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Action Nonce</span>
            <span className="text-xs font-mono font-medium text-foreground break-all block">
              {action.nonce}
            </span>
          </div>
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Approval Expiry (UTC)</span>
            <span className="text-xs font-mono font-medium text-foreground break-all block">
              {action.expiry}
            </span>
          </div>
        </div>

        {/* Items List */}
        <div className="bg-muted/20 rounded-lg border border-border overflow-hidden">
          <div className="px-4 py-2 border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
            Items to Purchase
          </div>
          <ul className="p-4 space-y-2">
            {action.items.map((item, idx) => (
              <li key={idx} className="flex justify-between items-center text-sm">
                <span className="text-foreground">{item.description}</span>
                <span className="font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded text-xs">
                  Qty: {item.quantity}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Financial Separation (No conversion!) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="p-4 rounded-lg border border-blue-500/20 bg-blue-500/5">
            <span className="text-xs uppercase tracking-wider text-blue-700 font-semibold block mb-1">
              Internal Simulated Budget (Separate from tADA)
            </span>
            <div className="text-2xl font-bold font-mono text-foreground">
              {formatLkr(action.total_lkr)}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {REQUIRED_PERSISTENT_LABELS.simulatedBudget}. No LKR-to-ADA conversion exists.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-purple-500/20 bg-purple-500/5">
            <span className="text-xs uppercase tracking-wider text-purple-700 font-semibold block mb-1">
              Cardano Preprod Prototype Escrow
            </span>
            <div className="text-2xl font-bold font-mono text-foreground">
              {action.escrow_amount_tada} {action.settlement_asset}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Fixed demo testnet amount locked in buyer-controlled Aiken validator.
            </p>
          </div>
        </div>

        {/* Addresses & Deadlines */}
        <div className="bg-muted/30 p-4 rounded-lg border border-border space-y-2 text-xs font-mono">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-muted-foreground">Payee Address (Preprod):</span>
            <span className="text-foreground break-all">{action.payee_address}</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-muted-foreground">Escrow Script Address (Preprod):</span>
            <span className="text-foreground break-all">{action.escrow_script_address}</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-muted-foreground">Refund Deadline (UTC):</span>
            <span className="text-foreground">{action.refund_deadline}</span>
          </div>
        </div>

        {/* Canonical Action Hash & Exact CIP-30 Message */}
        <div className="bg-background rounded-lg border border-border p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Canonical Action Hash (SHA-256 over RFC 8785 JSON)
            </span>
            <button
              type="button"
              onClick={handleCopyHash}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors font-mono"
            >
              {copied ? 'Copied!' : 'Copy Hash'}
            </button>
          </div>
          <div className="p-3 bg-muted/60 rounded border border-border font-mono text-xs text-foreground break-all select-all">
            {computedHash || 'Computing SHA-256...'}
          </div>
          {canonicalMessagePreview && (
            <div>
              <span className="text-[11px] font-semibold text-muted-foreground block mb-1">
                Exact CIP-30 <code className="font-mono">signData</code> Message Rebuilt by Server (Blueprint §6.5):
              </span>
              <pre className="p-2.5 bg-muted/40 rounded border border-border font-mono text-[11px] text-foreground whitespace-pre-wrap break-all">
                {canonicalMessagePreview}
              </pre>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Rejected Error Banner (assertive alert with real error code) */}
      {viewModel.showErrorBanner && errorCode && (
        <div
          role="alert"
          className="mb-6 p-4 rounded-lg border border-red-300 bg-red-50 text-red-900 space-y-1 text-xs"
        >
          <div className="font-bold flex items-center gap-2">
            <span>Approval Rejected — Error Code:</span>
            <code className="px-2 py-0.5 rounded bg-red-200/70 font-mono text-red-950">{errorCode}</code>
          </div>
          <p className="text-red-800">{errorMessage}</p>
        </div>
      )}

      {/* Approved State or Sign Action Button */}
      {viewModel.showApprovedCard && approvedSession ? (
        <div
          role="status"
          className="p-5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-emerald-500/10 text-emerald-600 shrink-0">
              <svg aria-hidden="true" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="flex-1 space-y-1 text-xs">
              <h4 className="text-sm font-bold text-foreground">
                Approval Recorded by Gateway (<code className="font-mono">POST /api/approvals</code>)
              </h4>
              <p className="text-muted-foreground">
                Status: <strong className="text-foreground">APPROVED</strong> · Ticket valid until{' '}
                <code className="font-mono">{approvedSession.ticket_expires_at}</code>.
              </p>
              {signatureHex && (
                <div className="mt-2 p-2 bg-background/80 rounded border border-border font-mono text-[11px] text-muted-foreground break-all">
                  COSE_Sign1: {signatureHex.slice(0, 96)}...
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <Link
              href="/settlement"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-slate-900 text-white font-semibold text-sm hover:bg-slate-800 transition-colors"
            >
              Proceed to Screen 3: Prepare &amp; Sign Escrow Lock
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
          <div className="text-xs text-muted-foreground">
            Signs the canonical approval message with CIP-30 <code className="font-mono">signMessage</code> and posts{' '}
            <code className="font-mono">{'{ action_id, signature, key }'}</code> to{' '}
            <code className="font-mono">POST /api/approvals</code>. Wallet never submits transactions.
          </div>
          <button
            type="button"
            onClick={handleSignAndApprove}
            disabled={viewModel.signButtonDisabled}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-md bg-slate-900 text-white font-semibold text-sm hover:bg-slate-800 transition-all disabled:opacity-50 cursor-pointer"
          >
            {viewModel.signButtonText}
          </button>
        </div>
      )}
    </div>
  );
}
