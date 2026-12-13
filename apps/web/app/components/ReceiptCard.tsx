'use client';

import React, { useEffect, useId, useState } from 'react';
import defaultSettlement from '../../mocks/settlement.json';
import defaultAction from '../../mocks/action.json';
import type { ProcurementDetailResponse } from '../../lib/api';
import {
  PUBLISHED_RECEIPT_KEY_FINGERPRINT,
  buildIndependentVerifierCliCommand,
  computeBrowserActionHashHex,
  getReceiptVerification,
  type VerifyReceiptApiResponse,
} from '../../lib/dv3-flows';
import {
  buildPreprodTxExplorerUrl,
  extractReceiptDocumentData,
  fingerprintToVisualStrip,
  groupFingerprintHex,
  isMidnightSimulatedFromReport,
  middleTruncate,
  presentVerificationCheck,
  type LedgerCheckPresentation,
} from '../../lib/receipt-format';

export interface ReceiptItem {
  receipt_id: string;
  verified: boolean;
  tampered: boolean;
  key_fingerprint: string;
}

export interface ReceiptCardProps {
  receipt?: ReceiptItem;
  isMockData?: boolean;
  /** Optional active procurement detail (real data only; missing fields are omitted). */
  detail?: ProcurementDetailResponse | null;
  /** Optional initial verification report (used for deterministic state rendering & tests). */
  initialVerifyReport?: VerifyReceiptApiResponse | null;
  /** Optional initial error state (used for deterministic state rendering & tests). */
  initialVerifyError?: { code: string; message: string } | null;
}

const UNCHECKED_LEDGER_SLOTS: readonly { readonly check: number; readonly title: string; readonly summary: string }[] = [
  { check: 1, title: 'Receipt signature', summary: 'Checks pinned Ed25519 key, kid, and receipt.v0 schema.' },
  { check: 2, title: 'Owner approval', summary: 'Checks owner CIP-30 COSE_Sign1 signature against buyer key.' },
  { check: 3, title: 'Escrow lock (Cardano)', summary: 'Checks lock tx confirmation and inline datum on Preprod.' },
  { check: 4, title: 'Action commitment', summary: 'Recomputes salted SHA-256 commitment against on-chain datum.' },
  { check: 5, title: 'Release payment', summary: 'Checks settlement spend, payee payout, and buyer signer.' },
  {
    check: 6,
    title: 'Midnight eligibility',
    summary: 'Simulated issuer disclosure (independent Midnight ZK proof check not implemented).',
  },
];

export default function ReceiptCard({
  receipt = defaultSettlement.receipt as ReceiptItem,
  isMockData = true,
  detail = null,
  initialVerifyReport = null,
  initialVerifyError = null,
}: ReceiptCardProps) {
  const receiptIdInputId = useId();

  const [receiptIdInput, setReceiptIdInput] = useState<string>(receipt.receipt_id);
  const [isVerifyingApi, setIsVerifyingApi] = useState<boolean>(false);
  const [apiVerifyReport, setApiVerifyReport] = useState<VerifyReceiptApiResponse | null>(initialVerifyReport);
  const [apiVerifyError, setApiVerifyError] = useState<{ code: string; message: string } | null>(initialVerifyError);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [expandedChecks, setExpandedChecks] = useState<Record<number, boolean>>(() => {
    if (!initialVerifyReport) return {};
    const firstFail = initialVerifyReport.checks.find((c) => c.status.toLowerCase() === 'fail');
    return firstFail ? { [firstFail.check]: true } : {};
  });
  const [mockActionSha256, setMockActionSha256] = useState<string>('');

  useEffect(() => {
    if (!isMockData) return;
    let cancelled = false;
    void computeBrowserActionHashHex(defaultAction as unknown as Record<string, unknown>).then((hex) => {
      if (!cancelled) setMockActionSha256(hex);
    });
    return () => {
      cancelled = true;
    };
  }, [isMockData]);

  const activeFingerprint = isMockData
    ? PUBLISHED_RECEIPT_KEY_FINGERPRINT
    : receipt.key_fingerprint || PUBLISHED_RECEIPT_KEY_FINGERPRINT;

  const copyText = (fieldKey: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedField(fieldKey);
      setTimeout(() => setCopiedField((prev) => (prev === fieldKey ? null : prev)), 2000);
    }
  };

  const handleVerifyViaGateway = async () => {
    setIsVerifyingApi(true);
    setApiVerifyError(null);
    try {
      const targetId = (isMockData ? receiptIdInput : receipt.receipt_id).trim();
      const report = await getReceiptVerification(targetId);
      setApiVerifyReport(report);
      const firstFail = report.checks.find((c) => c.status.toLowerCase() === 'fail');
      setExpandedChecks(firstFail ? { [firstFail.check]: true } : {});
    } catch (err: unknown) {
      const code =
        err !== null && typeof err === 'object' && 'code' in err
          ? String((err as { code: unknown }).code)
          : 'VERIFY_FAILED';
      const msg = err instanceof Error ? err.message : String(err);
      setApiVerifyError({ code, message: msg });
    } finally {
      setIsVerifyingApi(false);
    }
  };

  const handleDownloadVerificationReceipt = () => {
    if (!apiVerifyReport?.verification_receipt || typeof window === 'undefined') return;
    const safeId = apiVerifyReport.receipt_id.replace(/[^a-zA-Z0-9_-]/g, '') || 'receipt';
    const blob = new Blob([JSON.stringify(apiVerifyReport.verification_receipt, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `receipt-${safeId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const toggleCheck = (checkNum: number) => {
    setExpandedChecks((prev) => ({ ...prev, [checkNum]: !prev[checkNum] }));
  };

  const doc = extractReceiptDocumentData(receipt.receipt_id, isMockData ? null : detail, apiVerifyReport);
  const midnightSimulated = isMidnightSimulatedFromReport(apiVerifyReport);
  const cliCommand = buildIndependentVerifierCliCommand(apiVerifyReport?.receipt_id ?? receipt.receipt_id);
  const visualStrip = fingerprintToVisualStrip(activeFingerprint);
  const presentedChecks: readonly LedgerCheckPresentation[] = apiVerifyReport
    ? [...apiVerifyReport.checks]
        .sort((a, b) => a.check - b.check)
        .map((c) => presentVerificationCheck(c, midnightSimulated))
    : [];
  const firstFailedCheck = presentedChecks.find((c) => c.badge === 'FAIL') ?? null;

  const lockExplorerUrl = buildPreprodTxExplorerUrl(doc.lockTxId);
  const releaseExplorerUrl = buildPreprodTxExplorerUrl(doc.releaseTxId);
  const refundExplorerUrl = buildPreprodTxExplorerUrl(doc.refundTxId);

  const stampConfig = (() => {
    if (!apiVerifyReport) {
      return {
        label: 'Not checked',
        sublabel: 'UNVERIFIED — click Verify stored receipt',
        tone: 'border-[#c7c0b4] bg-[#f3f0e8] text-[#44403c]',
        icon: (
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="10" cy="10" r="7.5" />
            <path d="M10 6.5v4l2.5 1.5" strokeLinecap="round" />
          </svg>
        ),
      };
    }
    if (apiVerifyReport.verdict === 'VERIFIED') {
      return {
        label: 'VERIFIED',
        sublabel: midnightSimulated
          ? 'Signature and chain checks verified · Midnight check simulated'
          : 'All 6 checks verified',
        tone: 'border-[#166534]/40 bg-[#ecfdf5] text-[#166534]',
        icon: (
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M4.5 10.5 8 14l7.5-7.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ),
      };
    }
    if (apiVerifyReport.verdict === 'REJECTED') {
      return {
        label: 'INVALID',
        sublabel: firstFailedCheck
          ? `Failed at Check ${firstFailedCheck.check}: ${firstFailedCheck.title}`
          : 'Verification rejected — receipt or chain state mismatch',
        tone: 'border-[#b91c1c]/45 bg-[#fef2f2] text-[#b91c1c]',
        icon: (
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="m6 6 8 8M14 6l-8 8" strokeLinecap="round" />
          </svg>
        ),
      };
    }
    return {
      label: 'UNVERIFIABLE',
      sublabel: 'Chain indexer unreachable or awaiting confirmation depth',
      tone: 'border-[#92400e]/40 bg-[#fffbeb] text-[#92400e]',
      icon: (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M10 3.5 17 16H3L10 3.5Z" strokeLinejoin="round" />
          <path d="M10 8.5v3.5M10 14h.01" strokeLinecap="round" />
        </svg>
      ),
    };
  })();

  const renderLedgerBadge = (badge: LedgerCheckPresentation['badge']) => {
    if (badge === 'PASS') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700/25 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-950/50 dark:text-emerald-300">
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          PASS
        </span>
      );
    }
    if (badge === 'FAIL') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-red-700/30 bg-red-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-red-800 dark:border-red-400/30 dark:bg-red-950/60 dark:text-red-300">
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" strokeLinecap="round" />
          </svg>
          FAIL
        </span>
      );
    }
    if (badge === 'SIMULATED') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-700/35 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-900 dark:border-amber-400/35 dark:bg-amber-950/60 dark:text-amber-300">
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M8 2.5 14 13H2L8 2.5Z" strokeLinejoin="round" />
            <path d="M8 6.5v3M8 11.2h.01" strokeLinecap="round" />
          </svg>
          SIMULATED · NOT INDEPENDENTLY VERIFIED
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-stone-400/40 bg-stone-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300">
        UNVERIFIED
      </span>
    );
  };

  return (
    <div className="sx-receipt-print-root space-y-5">
      {isMockData && (
        <div className="sx-no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-600/35 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="font-mono font-semibold">MOCK RECEIPT PREVIEW</span>
          <span>
            Gateway offline or unauthenticated. Displaying labelled fixture metadata (no live verification run).
            {mockActionSha256 ? ` Fixture hash: ${middleTruncate(mockActionSha256, 8, 6)}` : ''}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN — RECEIPT "PAPER" (sticky on desktop, warm paper in BOTH themes) */}
        <article
          aria-label="Signed verification receipt document"
          className="lg:sticky lg:top-6 lg:col-span-5"
        >
          <div className="sx-receipt-perforation-top" aria-hidden="true" />
          <div className="sx-receipt-paper overflow-hidden">
            {/* Brand Header Band — uses existing --sx-brand CSS variable */}
            <div
              className="flex items-center justify-between px-5 py-3.5"
              style={{ backgroundColor: 'var(--sx-brand)', color: 'var(--sx-brand-on)' }}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-[0.14em]">SEYVIXA</span>
                <span className="text-xs opacity-75">·</span>
                <span className="font-mono text-xs opacity-95">receipt.v0</span>
              </div>
              <span className="rounded border border-white/30 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider">
                Signed Document
              </span>
            </div>

            <div className="space-y-5 p-5">
              {/* Status Stamp & Verifier Attribution */}
              <div className="space-y-2">
                <div
                  key={apiVerifyReport ? `${apiVerifyReport.verdict}-${apiVerifyReport.receipt_id}` : 'unchecked'}
                  role="status"
                  aria-live="polite"
                  className={`sx-stamp-animate flex items-start gap-2.5 rounded-md border-2 px-3.5 py-2.5 ${stampConfig.tone}`}
                >
                  <span className="mt-0.5">{stampConfig.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold tracking-wider">
                        {stampConfig.label}
                      </span>
                      {apiVerifyReport && (
                        <span className="font-mono text-[10px] font-medium uppercase opacity-80">
                          via SEYVIXA server
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs leading-snug">{stampConfig.sublabel}</p>
                  </div>
                </div>

                {apiVerifyReport && midnightSimulated && (
                  <div className="flex items-center gap-2 rounded border border-[#92400e]/35 bg-[#fffbeb] px-3 py-1.5 text-[11px] text-[#92400e]">
                    <span className="font-mono font-bold">MIDNIGHT: SIMULATED</span>
                    <span className="truncate">Level 2 · Not independently verified</span>
                  </div>
                )}
              </div>

              {/* Focal Amount (ONLY if real locked_lovelace exists on verified receipt) */}
              {doc.lockedAdaFormatted && (
                <div className="sx-paper-subtle-bg rounded-md border px-4 py-3 text-center">
                  <div className="sx-paper-muted text-[10px] font-semibold uppercase tracking-widest">
                    {doc.outcome === 'released'
                      ? 'Released Escrow (Cardano Preprod)'
                      : doc.outcome === 'refunded'
                        ? 'Refunded Escrow (Cardano Preprod)'
                        : 'Locked Escrow (Cardano Preprod)'}
                  </div>
                  <div className="sx-paper-ink mt-1 font-mono text-2xl font-bold tracking-tight">
                    ₳ {doc.lockedAdaFormatted}{' '}
                    <span className="text-sm font-semibold">tADA</span>
                  </div>
                  {doc.lockedLovelaceRaw && (
                    <div className="sx-paper-muted mt-0.5 font-mono text-[10px]">
                      {doc.lockedLovelaceRaw} lovelace · test ADA has no monetary value
                    </div>
                  )}
                </div>
              )}

              {/* Dashed Leader Rows — strictly real fields only; missing fields omitted */}
              <dl className="text-xs">
                <div className="sx-leader-row">
                  <dt className="sx-paper-muted shrink-0 font-medium">Receipt ID</dt>
                  <dd className="sx-paper-ink flex min-w-0 items-center gap-1.5 font-mono">
                    <span title={doc.receiptId} className="truncate">
                      {middleTruncate(doc.receiptId, 8, 8)}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('receipt_id', doc.receiptId)}
                      aria-label="Copy full receipt ID"
                      className="sx-no-print shrink-0 rounded border border-[#cfc8bc] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                    >
                      {copiedField === 'receipt_id' ? 'Copied' : 'Copy'}
                    </button>
                  </dd>
                </div>

                {doc.procurementId && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Procurement</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1.5 font-mono">
                      <span title={doc.procurementId} className="truncate">
                        {middleTruncate(doc.procurementId, 8, 8)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('procurement_id', doc.procurementId!)}
                        aria-label="Copy procurement ID"
                        className="sx-no-print shrink-0 rounded border border-[#cfc8bc] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        {copiedField === 'procurement_id' ? 'Copied' : 'Copy'}
                      </button>
                    </dd>
                  </div>
                )}

                {doc.simulatedLkrBudget && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Simulated budget</dt>
                    <dd className="sx-paper-ink font-mono font-semibold">
                      LKR {doc.simulatedLkrBudget}{' '}
                      <span className="sx-paper-muted font-sans text-[10px] font-normal">(simulated)</span>
                    </dd>
                  </div>
                )}

                {doc.createdAt && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Issued</dt>
                    <dd className="sx-paper-ink font-mono text-[11px]">{doc.createdAt}</dd>
                  </div>
                )}

                {doc.network && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Network</dt>
                    <dd className="sx-paper-ink font-mono uppercase">{doc.network}</dd>
                  </div>
                )}

                {doc.outcome && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Outcome</dt>
                    <dd className="sx-paper-ink font-mono uppercase">{doc.outcome}</dd>
                  </div>
                )}

                {doc.lockTxId && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Lock tx</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1.5 font-mono">
                      <span title={doc.lockTxId} className="truncate">
                        {middleTruncate(doc.lockTxId, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('lock_tx', doc.lockTxId!)}
                        aria-label="Copy lock transaction hash"
                        className="sx-no-print shrink-0 rounded border border-[#cfc8bc] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        {copiedField === 'lock_tx' ? 'Copied' : 'Copy'}
                      </button>
                      {lockExplorerUrl && (
                        <a
                          href={lockExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open lock transaction on CardanoScan Preprod"
                          className="sx-no-print shrink-0 font-sans text-[11px] font-semibold underline"
                          style={{ color: 'var(--sx-brand)' }}
                        >
                          ↗
                        </a>
                      )}
                    </dd>
                  </div>
                )}

                {doc.releaseTxId && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Release tx</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1.5 font-mono">
                      <span title={doc.releaseTxId} className="truncate">
                        {middleTruncate(doc.releaseTxId, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('release_tx', doc.releaseTxId!)}
                        aria-label="Copy release transaction hash"
                        className="sx-no-print shrink-0 rounded border border-[#cfc8bc] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        {copiedField === 'release_tx' ? 'Copied' : 'Copy'}
                      </button>
                      {releaseExplorerUrl && (
                        <a
                          href={releaseExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open release transaction on CardanoScan Preprod"
                          className="sx-no-print shrink-0 font-sans text-[11px] font-semibold underline"
                          style={{ color: 'var(--sx-brand)' }}
                        >
                          ↗
                        </a>
                      )}
                    </dd>
                  </div>
                )}

                {doc.refundTxId && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Refund tx</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1.5 font-mono">
                      <span title={doc.refundTxId} className="truncate">
                        {middleTruncate(doc.refundTxId, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('refund_tx', doc.refundTxId!)}
                        aria-label="Copy refund transaction hash"
                        className="sx-no-print shrink-0 rounded border border-[#cfc8bc] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        {copiedField === 'refund_tx' ? 'Copied' : 'Copy'}
                      </button>
                      {refundExplorerUrl && (
                        <a
                          href={refundExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open refund transaction on CardanoScan Preprod"
                          className="sx-no-print shrink-0 font-sans text-[11px] font-semibold underline"
                          style={{ color: 'var(--sx-brand)' }}
                        >
                          ↗
                        </a>
                      )}
                    </dd>
                  </div>
                )}

                {doc.escrowUtxoRef && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0 font-medium">Escrow UTxO</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1.5 font-mono">
                      <span title={doc.escrowUtxoRef} className="truncate">
                        {middleTruncate(doc.escrowUtxoRef, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('utxo_ref', doc.escrowUtxoRef!)}
                        aria-label="Copy escrow UTxO reference"
                        className="sx-no-print shrink-0 rounded border border-[#cfc8bc] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        {copiedField === 'utxo_ref' ? 'Copied' : 'Copy'}
                      </button>
                    </dd>
                  </div>
                )}
              </dl>

              {/* Fingerprint Block + Deterministic Visual Strip */}
              <div className="sx-paper-subtle-bg space-y-2 rounded-md border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="sx-paper-muted text-[10px] font-semibold uppercase tracking-wider">
                    Pinned Signing Key Fingerprint (SHA-256)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('fingerprint', activeFingerprint)}
                    aria-label="Copy trusted key fingerprint"
                    className="sx-no-print rounded border border-[#cfc8bc] px-2 py-0.5 text-[10px] font-semibold text-[#242424] hover:bg-[#ebe6dc] focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                  >
                    {copiedField === 'fingerprint' ? 'Copied' : 'Copy hex'}
                  </button>
                </div>

                <p className="sx-paper-ink break-all font-mono text-[11px] leading-relaxed select-all">
                  {groupFingerprintHex(activeFingerprint)}
                </p>

                {visualStrip.length > 0 && (
                  <div className="pt-1">
                    <div
                      className="flex h-4 items-end gap-0.5"
                      aria-hidden="true"
                    >
                      {visualStrip.map((seg) => (
                        <span
                          key={seg.index}
                          className="flex-1 rounded-[1px]"
                          style={{
                            height: `${seg.heightPct}%`,
                            opacity: seg.opacity,
                            backgroundColor: seg.isAccent ? 'var(--sx-brand)' : '#242424',
                          }}
                        />
                      ))}
                    </div>
                    <p className="sx-paper-muted mt-1 text-[10px]">
                      Visual aid only — compare the hex. Pinned in{' '}
                      <code className="font-mono text-[#111111]">keys/receipt-signing-public.json</code> (kid{' '}
                      <code className="font-mono text-[#111111]">{doc.keyId ?? activeFingerprint.slice(0, 16)}</code>).
                    </p>
                  </div>
                )}
              </div>

              {/* Persistent On-Receipt Disclosures (always included in screenshots & print) */}
              <footer className="border-t border-dashed border-[#d8d1c5] pt-3 text-[11px] leading-relaxed">
                <p className="sx-paper-muted font-medium">
                  Cardano testnet — test ADA has no monetary value
                </p>
                <p className="sx-paper-muted">
                  Simulated LKR — not real money · Buyer-controlled prototype escrow
                </p>
              </footer>
            </div>
          </div>
          <div className="sx-receipt-perforation-bottom" aria-hidden="true" />
        </article>

        {/* RIGHT COLUMN — ACTIONS, 6-CHECK VERIFICATION LEDGER, TRUST PANEL & CLI */}
        <section aria-label="Verification ledger and independent checks" className="space-y-5 lg:col-span-7">
          {/* Action Toolbar */}
          <div className="sx-no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              {isMockData && (
                <div className="flex items-center gap-2">
                  <label htmlFor={receiptIdInputId} className="sr-only">
                    Receipt ID
                  </label>
                  <input
                    id={receiptIdInputId}
                    type="text"
                    value={receiptIdInput}
                    onChange={(e) => setReceiptIdInput(e.target.value)}
                    spellCheck={false}
                    className="w-44 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                </div>
              )}
              <button
                type="button"
                disabled={isVerifyingApi || !(isMockData ? receiptIdInput.trim() : receipt.receipt_id.trim())}
                onClick={handleVerifyViaGateway}
                className="inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)] focus:ring-offset-2"
                style={{ backgroundColor: 'var(--sx-brand)', color: 'var(--sx-brand-on)' }}
              >
                {isVerifyingApi
                  ? 'Verifying…'
                  : apiVerifyReport
                    ? 'Re-verify stored receipt'
                    : 'Verify stored receipt'}
              </button>

              <button
                type="button"
                disabled={!apiVerifyReport?.verification_receipt}
                onClick={() =>
                  apiVerifyReport?.verification_receipt &&
                  copyText('receipt_json', JSON.stringify(apiVerifyReport.verification_receipt, null, 2))
                }
                className="rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
              >
                {copiedField === 'receipt_json' ? 'Copied JSON' : 'Copy JSON'}
              </button>

              <button
                type="button"
                disabled={!apiVerifyReport?.verification_receipt}
                onClick={handleDownloadVerificationReceipt}
                className="rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
              >
                Download JSON
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              aria-label="Print receipt document"
              className="rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
            >
              Print
            </button>
          </div>

          {/* API Error State */}
          {apiVerifyError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-600/35 bg-red-50 p-4 text-xs text-red-950 dark:bg-red-950/40 dark:text-red-200"
            >
              <div>
                <p className="font-semibold">
                  Verification request failed (<code className="font-mono">{apiVerifyError.code}</code>)
                </p>
                <p className="mt-0.5 opacity-90">{apiVerifyError.message}</p>
              </div>
              <button
                type="button"
                onClick={handleVerifyViaGateway}
                className="rounded-md border border-red-700/40 px-3 py-1.5 font-semibold hover:bg-red-100 dark:hover:bg-red-900/50"
              >
                Retry
              </button>
            </div>
          )}

          {/* 6-Check Verification Ledger */}
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Verification Ledger</h2>
                <p className="text-xs text-muted-foreground">
                  {apiVerifyReport
                    ? `Checked by SEYVIXA server (${apiVerifyReport.view} view). Expand any row for verbatim technical detail.`
                    : 'Six cryptographic and on-chain checks run when you verify the stored receipt.'}
                </p>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {apiVerifyReport ? `${presentedChecks.length} checks` : 'Not checked'}
              </span>
            </div>

            <ol className="mt-4 space-y-3">
              {apiVerifyReport
                ? presentedChecks.map((item, idx) => {
                    const isOpen = Boolean(expandedChecks[item.check]);
                    const nodeTone =
                      item.badge === 'PASS'
                        ? 'border-emerald-700/40 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : item.badge === 'FAIL'
                          ? 'border-red-700/50 bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                          : item.badge === 'SIMULATED'
                            ? 'border-amber-700/50 bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'border-border bg-muted text-muted-foreground';
                    const rowBorder =
                      item.badge === 'FAIL'
                        ? 'border-red-600/45 bg-red-50/40 dark:bg-red-950/20'
                        : item.badge === 'SIMULATED'
                          ? 'border-amber-600/40 bg-amber-50/35 dark:bg-amber-950/15'
                          : 'border-border bg-background/60';

                    return (
                      <li
                        key={item.check}
                        className={`sx-ledger-item rounded-lg border p-3.5 ${rowBorder}`}
                        style={{ animationDelay: `${idx * 40}ms` }}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold ${nodeTone}`}
                          >
                            {item.check}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                              {renderLedgerBadge(item.badge)}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                              {item.plainExplanation}
                            </p>

                            <div className="sx-no-print mt-2">
                              <button
                                type="button"
                                aria-expanded={isOpen}
                                onClick={() => toggleCheck(item.check)}
                                className="text-[11px] font-semibold underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                                style={{ color: 'var(--sx-brand-text)' }}
                              >
                                {isOpen ? 'Hide technical detail' : 'Technical detail'}
                              </button>
                            </div>

                            {isOpen && (
                              <div className="mt-2 rounded-md border border-border bg-muted/60 p-2.5 font-mono text-[11px] leading-relaxed text-foreground break-words">
                                {item.technicalDetail}
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })
                : UNCHECKED_LEDGER_SLOTS.map((slot) => (
                    <li
                      key={slot.check}
                      className="rounded-lg border border-border bg-background/50 p-3.5"
                    >
                      <div className="flex items-start gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-muted font-mono text-xs font-semibold text-muted-foreground">
                          {slot.check}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground">{slot.title}</h3>
                            {renderLedgerBadge(slot.check === 6 ? 'SIMULATED' : 'UNVERIFIED')}
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">{slot.summary}</p>
                        </div>
                      </div>
                    </li>
                  ))}
            </ol>
          </div>

          {/* Trust Boundary Panel: What this proves vs. What it does NOT prove */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                What this proves
              </h3>
              <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                <li>• Receipt signed by the pinned Ed25519 key in <code className="font-mono text-foreground">keys/receipt-signing-public.json</code>.</li>
                <li>• Owner CIP-30 wallet approval matches the on-chain Cardano Preprod buyer key.</li>
                <li>• Salted action commitment matches the on-chain inline escrow datum and settlement spend.</li>
              </ul>
            </div>

            <div className="rounded-xl border border-amber-600/35 bg-card p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                What it does NOT prove
              </h3>
              <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                <li>
                  • {apiVerifyReport?.midnight_note ??
                    'Midnight verification rests on SEYVIXA’s signature (independent Midnight proof check is not implemented; issuer is simulated).'}
                </li>
                <li>• Cardano Preprod test ADA has no monetary value; simulated LKR is not real money.</li>
                <li>• Off-chain physical delivery or fiat bank settlement is not verified on-chain.</li>
              </ul>
            </div>
          </div>

          {/* Independent Zero-Trust CLI Verifier Panel */}
          {/* Standalone CLI Verification — collapsed by default for clean business UX, expandable for judges/auditors */}
          <details className="sx-no-print rounded-xl border border-border bg-card p-4">
            <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Independent CLI Verification (for Auditors &amp; Judges)
                </span>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Run this yourself; the UI did not run it. Checks the downloaded JSON directly against Cardano Preprod with zero server access.
                </p>
              </div>
              <span className="rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                Show CLI command
              </span>
            </summary>
            <div className="mt-3 pt-3 border-t border-border space-y-2.5">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => copyText('cli', cliCommand)}
                  aria-label="Copy independent verifier CLI command"
                  className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                >
                  {copiedField === 'cli' ? 'Copied command' : 'Copy verify command'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-[#18181b] p-3 font-mono text-[11px] leading-relaxed text-[#f4f4f5]">
                <code>{cliCommand}</code>
              </pre>
            </div>
          </details>
        </section>
      </div>
    </div>
  );
}
