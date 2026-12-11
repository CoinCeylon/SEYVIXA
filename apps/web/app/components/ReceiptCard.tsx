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
  { check: 1, title: 'Receipt signature', summary: 'Pinned Ed25519 key, kid, and receipt.v0 schema.' },
  { check: 2, title: 'Owner approval', summary: 'Owner CIP-30 COSE_Sign1 signature against buyer key.' },
  { check: 3, title: 'Escrow lock (Cardano)', summary: 'Lock transaction confirmation and inline datum on Preprod.' },
  { check: 4, title: 'Action commitment', summary: 'Salted SHA-256 commitment against on-chain datum.' },
  { check: 5, title: 'Release payment', summary: 'Settlement spend, payee payout, and buyer signer.' },
  {
    check: 6,
    title: 'Midnight eligibility',
    summary: 'Simulated issuer disclosure (independent Midnight ZK check not implemented).',
  },
];

function CopyIcon({ copied }: { copied: boolean }) {
  if (copied) {
    return (
      <svg className="h-3.5 w-3.5 text-emerald-700" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="5.5" y="5.5" width="7.5" height="8" rx="1.25" />
      <path d="M10.5 5.5V3.75A1.25 1.25 0 0 0 9.25 2.5H4.25A1.25 1.25 0 0 0 3 3.75v6A1.25 1.25 0 0 0 4.25 11H5.5" />
    </svg>
  );
}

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
      setTimeout(() => setCopiedField((prev) => (prev === fieldKey ? null : prev)), 1800);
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
        sublabel: 'UNVERIFIED — run verification to check signature and chain state.',
        tone: 'border-[#d6d0c4] bg-[#f4f1ea] text-[#44403c]',
        dot: '#78716c',
      };
    }
    if (apiVerifyReport.verdict === 'VERIFIED') {
      return {
        label: 'VERIFIED',
        sublabel: midnightSimulated
          ? 'Signature and chain checks verified · Midnight check simulated'
          : 'All 6 checks verified',
        tone: 'border-[#166534]/30 bg-[#ecfdf5] text-[#166534]',
        dot: '#166534',
      };
    }
    if (apiVerifyReport.verdict === 'REJECTED') {
      return {
        label: 'INVALID',
        sublabel: firstFailedCheck
          ? `Failed at Check ${firstFailedCheck.check}: ${firstFailedCheck.title}`
          : 'Verification rejected — receipt or chain state mismatch.',
        tone: 'border-[#b91c1c]/35 bg-[#fef2f2] text-[#b91c1c]',
        dot: '#b91c1c',
      };
    }
    return {
      label: 'UNVERIFIABLE',
      sublabel: 'Chain indexer unreachable or awaiting confirmation depth.',
      tone: 'border-[#92400e]/35 bg-[#fffbeb] text-[#92400e]',
      dot: '#92400e',
    };
  })();

  const renderLedgerStatus = (badge: LedgerCheckPresentation['badge']) => {
    if (badge === 'PASS') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          PASS
        </span>
      );
    }
    if (badge === 'FAIL') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-red-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" strokeLinecap="round" />
          </svg>
          FAIL
        </span>
      );
    }
    if (badge === 'SIMULATED') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-700/30 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/50 dark:text-amber-300">
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M8 2.5 14 13H2L8 2.5Z" strokeLinejoin="round" />
            <path d="M8 6.5v3M8 11.2h.01" strokeLinecap="round" />
          </svg>
          SIMULATED · NOT INDEPENDENTLY VERIFIED
        </span>
      );
    }
    return (
      <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground">
        UNVERIFIED
      </span>
    );
  };

  return (
    <div className="sx-receipt-print-root space-y-5">
      {isMockData && (
        <div className="sx-no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-600/35 bg-amber-50 px-4 py-2 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="font-mono font-semibold">MOCK RECEIPT PREVIEW</span>
          <span>
            Gateway offline or unauthenticated. Showing labelled fixture metadata.
            {mockActionSha256 ? ` Fixture hash: ${middleTruncate(mockActionSha256, 8, 6)}` : ''}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN — SIGNED RECEIPT "PAPER" (sticky on desktop, warm paper in BOTH themes) */}
        <article
          aria-label="Signed verification receipt document"
          className="lg:sticky lg:top-6 lg:col-span-5"
        >
          <div className="sx-receipt-perforation-top" aria-hidden="true" />
          <div className="sx-receipt-paper overflow-hidden">
            {/* Restrained Brand Header Band — uses existing --sx-brand CSS variable */}
            <div
              className="flex items-center justify-between px-5 py-3"
              style={{ backgroundColor: 'var(--sx-brand)', color: 'var(--sx-brand-on)' }}
            >
              <span className="text-[13px] font-bold tracking-[0.16em]">SEYVIXA</span>
              <span className="font-mono text-[11px] opacity-90">receipt.v0</span>
            </div>

            <div className="space-y-4 px-5 py-5">
              {/* Single Crisp Status Stamp (no redundant stacked alert boxes) */}
              <div
                key={apiVerifyReport ? `${apiVerifyReport.verdict}-${apiVerifyReport.receipt_id}` : 'unchecked'}
                role="status"
                aria-live="polite"
                className={`sx-stamp-animate rounded-md border px-3.5 py-2.5 ${stampConfig.tone}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: stampConfig.dot }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-xs font-bold tracking-[0.08em]">
                      {stampConfig.label}
                    </span>
                    {apiVerifyReport && (
                      <span className="font-mono text-[10px] opacity-75">· SEYVIXA server</span>
                    )}
                  </div>
                  {apiVerifyReport && midnightSimulated && (
                    <span className="font-mono text-[10px] font-semibold text-[#92400e]">
                      MIDNIGHT: SIMULATED
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11.5px] leading-snug">{stampConfig.sublabel}</p>
              </div>

              {/* Clean Editorial Amount Block (zero nested boxes) */}
              {doc.lockedAdaFormatted && (
                <div className="border-b border-[#e5e0d6] pb-4 pt-1 text-center">
                  <div className="sx-paper-muted font-mono text-[10px] font-medium uppercase tracking-[0.14em]">
                    {doc.outcome === 'released'
                      ? 'Released Escrow · Cardano Preprod'
                      : doc.outcome === 'refunded'
                        ? 'Refunded Escrow · Cardano Preprod'
                        : 'Locked Escrow · Cardano Preprod'}
                  </div>
                  <div className="sx-paper-ink mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums">
                    ₳ {doc.lockedAdaFormatted}{' '}
                    <span className="text-sm font-semibold tracking-normal">tADA</span>
                  </div>
                  {doc.lockedLovelaceRaw && (
                    <div className="sx-paper-muted mt-0.5 font-mono text-[10px]">
                      {doc.lockedLovelaceRaw} lovelace · testnet only
                    </div>
                  )}
                </div>
              )}

              {/* Dashed Leader Metadata Rows (real fields only; missing fields omitted) */}
              <dl className="text-xs">
                <div className="sx-leader-row">
                  <dt className="sx-paper-muted shrink-0">Receipt ID</dt>
                  <dd className="sx-paper-ink flex min-w-0 items-center gap-1 font-mono">
                    <span title={doc.receiptId} className="truncate">
                      {middleTruncate(doc.receiptId, 8, 8)}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('receipt_id', doc.receiptId)}
                      aria-label="Copy full receipt ID"
                      className="sx-no-print sx-paper-action rounded p-1 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                    >
                      <CopyIcon copied={copiedField === 'receipt_id'} />
                    </button>
                  </dd>
                </div>

                {doc.procurementId && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0">Procurement</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1 font-mono">
                      <span title={doc.procurementId} className="truncate">
                        {middleTruncate(doc.procurementId, 8, 8)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('procurement_id', doc.procurementId!)}
                        aria-label="Copy procurement ID"
                        className="sx-no-print sx-paper-action rounded p-1 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        <CopyIcon copied={copiedField === 'procurement_id'} />
                      </button>
                    </dd>
                  </div>
                )}

                {doc.simulatedLkrBudget && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0">Simulated budget</dt>
                    <dd className="sx-paper-ink font-mono font-medium">
                      LKR {doc.simulatedLkrBudget}{' '}
                      <span className="sx-paper-muted font-sans text-[10px]">(simulated)</span>
                    </dd>
                  </div>
                )}

                {doc.createdAt && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0">Issued</dt>
                    <dd className="sx-paper-ink font-mono text-[11px]">{doc.createdAt}</dd>
                  </div>
                )}

                {doc.network && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0">Network</dt>
                    <dd className="sx-paper-ink font-mono uppercase">{doc.network}</dd>
                  </div>
                )}

                {doc.outcome && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0">Outcome</dt>
                    <dd className="sx-paper-ink font-mono uppercase">{doc.outcome}</dd>
                  </div>
                )}

                {doc.lockTxId && (
                  <div className="sx-leader-row">
                    <dt className="sx-paper-muted shrink-0">Lock tx</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1 font-mono">
                      <span title={doc.lockTxId} className="truncate">
                        {middleTruncate(doc.lockTxId, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('lock_tx', doc.lockTxId!)}
                        aria-label="Copy lock transaction hash"
                        className="sx-no-print sx-paper-action rounded p-1 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        <CopyIcon copied={copiedField === 'lock_tx'} />
                      </button>
                      {lockExplorerUrl && (
                        <a
                          href={lockExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open lock transaction on CardanoScan Preprod"
                          className="sx-no-print rounded px-1 py-0.5 font-sans text-[11px] font-semibold hover:bg-[#ede9e0]"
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
                    <dt className="sx-paper-muted shrink-0">Release tx</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1 font-mono">
                      <span title={doc.releaseTxId} className="truncate">
                        {middleTruncate(doc.releaseTxId, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('release_tx', doc.releaseTxId!)}
                        aria-label="Copy release transaction hash"
                        className="sx-no-print sx-paper-action rounded p-1 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        <CopyIcon copied={copiedField === 'release_tx'} />
                      </button>
                      {releaseExplorerUrl && (
                        <a
                          href={releaseExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open release transaction on CardanoScan Preprod"
                          className="sx-no-print rounded px-1 py-0.5 font-sans text-[11px] font-semibold hover:bg-[#ede9e0]"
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
                    <dt className="sx-paper-muted shrink-0">Refund tx</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1 font-mono">
                      <span title={doc.refundTxId} className="truncate">
                        {middleTruncate(doc.refundTxId, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('refund_tx', doc.refundTxId!)}
                        aria-label="Copy refund transaction hash"
                        className="sx-no-print sx-paper-action rounded p-1 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        <CopyIcon copied={copiedField === 'refund_tx'} />
                      </button>
                      {refundExplorerUrl && (
                        <a
                          href={refundExplorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open refund transaction on CardanoScan Preprod"
                          className="sx-no-print rounded px-1 py-0.5 font-sans text-[11px] font-semibold hover:bg-[#ede9e0]"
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
                    <dt className="sx-paper-muted shrink-0">Escrow UTxO</dt>
                    <dd className="sx-paper-ink flex min-w-0 items-center gap-1 font-mono">
                      <span title={doc.escrowUtxoRef} className="truncate">
                        {middleTruncate(doc.escrowUtxoRef, 8, 6)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('utxo_ref', doc.escrowUtxoRef!)}
                        aria-label="Copy escrow UTxO reference"
                        className="sx-no-print sx-paper-action rounded p-1 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                      >
                        <CopyIcon copied={copiedField === 'utxo_ref'} />
                      </button>
                    </dd>
                  </div>
                )}
              </dl>

              {/* Hairline-Separated Fingerprint Block + Slim Deterministic Visual Strip */}
              <div className="space-y-2 border-t border-[#e5e0d6] pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="sx-paper-muted font-mono text-[10px] font-semibold uppercase tracking-[0.1em]">
                    Signing Key Fingerprint (SHA-256)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('fingerprint', activeFingerprint)}
                    aria-label="Copy trusted key fingerprint"
                    className="sx-no-print sx-paper-action inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                  >
                    <CopyIcon copied={copiedField === 'fingerprint'} />
                    {copiedField === 'fingerprint' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <p className="sx-paper-ink break-all font-mono text-[10.5px] leading-relaxed select-all">
                  {groupFingerprintHex(activeFingerprint)}
                </p>

                {visualStrip.length > 0 && (
                  <div className="pt-0.5">
                    <div className="flex h-3 items-end gap-0.5" aria-hidden="true">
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
                    <p className="sx-paper-muted mt-1.5 text-[10px]">
                      Visual aid only — compare the hex. Pinned in{' '}
                      <code className="font-mono text-[#111111]">keys/receipt-signing-public.json</code> (kid{' '}
                      <code className="font-mono text-[#111111]">{doc.keyId ?? activeFingerprint.slice(0, 16)}</code>).
                    </p>
                  </div>
                )}
              </div>

              {/* Persistent On-Receipt Disclosures */}
              <footer className="border-t border-dashed border-[#ded8cc] pt-3 text-[10.5px] leading-relaxed">
                <p className="sx-paper-muted">
                  Cardano testnet — test ADA has no monetary value · Simulated LKR — not real money
                </p>
              </footer>
            </div>
          </div>
          <div className="sx-receipt-perforation-bottom" aria-hidden="true" />
        </article>

        {/* RIGHT COLUMN — SLEEK ACTIONS + CONTINUOUS 6-CHECK VERIFICATION LEDGER + TRUST + CLI */}
        <section aria-label="Verification ledger and independent checks" className="space-y-4 lg:col-span-7">
          {/* Minimal Action Strip */}
          <div className="sx-no-print flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {isMockData && (
                <div>
                  <label htmlFor={receiptIdInputId} className="sr-only">
                    Receipt ID
                  </label>
                  <input
                    id={receiptIdInputId}
                    type="text"
                    value={receiptIdInput}
                    onChange={(e) => setReceiptIdInput(e.target.value)}
                    spellCheck={false}
                    className="w-44 rounded-md border border-border bg-card px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                </div>
              )}
              <button
                type="button"
                disabled={isVerifyingApi || !(isMockData ? receiptIdInput.trim() : receipt.receipt_id.trim())}
                onClick={handleVerifyViaGateway}
                className="inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-92 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)] focus:ring-offset-2"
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
                className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
              >
                {copiedField === 'receipt_json' ? 'Copied JSON' : 'Copy JSON'}
              </button>

              <button
                type="button"
                disabled={!apiVerifyReport?.verification_receipt}
                onClick={handleDownloadVerificationReceipt}
                className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
              >
                Download JSON
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              aria-label="Print receipt document"
              className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
            >
              Print
            </button>
          </div>

          {/* API Error State */}
          {apiVerifyError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-600/35 bg-red-50 px-4 py-3 text-xs text-red-950 dark:bg-red-950/40 dark:text-red-200"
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
                className="rounded-md border border-red-700/40 px-3 py-1 font-semibold hover:bg-red-100 dark:hover:bg-red-900/50"
              >
                Retry
              </button>
            </div>
          )}

          {/* Continuous Hairline Verification Ledger (zero box-inside-box clutter) */}
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Verification Ledger</h2>
                <p className="text-xs text-muted-foreground">
                  {apiVerifyReport
                    ? `Checked by SEYVIXA server (${apiVerifyReport.view} view). Select any row for verbatim verifier output.`
                    : 'Run verification to inspect all six cryptographic and on-chain checks.'}
                </p>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {apiVerifyReport ? `${presentedChecks.length} checks` : 'Not checked'}
              </span>
            </div>

            <ol className="divide-y divide-border">
              {apiVerifyReport
                ? presentedChecks.map((item, idx) => {
                    const isOpen = Boolean(expandedChecks[item.check]);
                    const nodeTone =
                      item.badge === 'PASS'
                        ? 'border-emerald-700/35 text-emerald-700 dark:text-emerald-400'
                        : item.badge === 'FAIL'
                          ? 'border-red-700/50 bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : item.badge === 'SIMULATED'
                            ? 'border-amber-700/45 bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-300'
                            : 'border-border text-muted-foreground';
                    const rowTint =
                      item.badge === 'FAIL'
                        ? 'bg-red-50/45 dark:bg-red-950/15'
                        : item.badge === 'SIMULATED'
                          ? 'bg-amber-50/35 dark:bg-amber-950/10'
                          : '';

                    return (
                      <li
                        key={item.check}
                        className={`sx-ledger-item px-5 py-3.5 ${rowTint}`}
                        style={{ animationDelay: `${idx * 40}ms` }}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-semibold ${nodeTone}`}
                          >
                            {item.check}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-[13px] font-semibold text-foreground">{item.title}</h3>
                              {renderLedgerStatus(item.badge)}
                            </div>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                              {item.plainExplanation}
                            </p>

                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => toggleCheck(item.check)}
                              className="sx-no-print mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium hover:underline focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                              style={{ color: 'var(--sx-brand-text)' }}
                            >
                              <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                              {isOpen ? 'Hide technical detail' : 'Technical detail'}
                            </button>

                            {isOpen && (
                              <div className="mt-2 rounded-md border border-border bg-muted/60 px-3 py-2 font-mono text-[11px] leading-relaxed text-foreground break-words">
                                {item.technicalDetail}
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })
                : UNCHECKED_LEDGER_SLOTS.map((slot) => (
                    <li key={slot.check} className="px-5 py-3">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border font-mono text-[11px] text-muted-foreground">
                          {slot.check}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-[13px] font-semibold text-foreground">{slot.title}</h3>
                            {renderLedgerStatus(slot.check === 6 ? 'SIMULATED' : 'UNVERIFIED')}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">{slot.summary}</p>
                        </div>
                      </div>
                    </li>
                  ))}
            </ol>

            {/* Integrated Trust Boundary Footer (inside the same ledger card — clean editorial split) */}
            <div className="grid grid-cols-1 divide-y divide-border border-t border-border bg-muted/25 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="px-5 py-4">
                <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-foreground">
                  What this proves
                </h3>
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-muted-foreground">
                  <li>• Signed by pinned Ed25519 key in <code className="font-mono text-foreground">keys/receipt-signing-public.json</code>.</li>
                  <li>• Owner CIP-30 approval matches the on-chain Cardano Preprod buyer key.</li>
                  <li>• Salted commitment matches the on-chain datum and settlement spend.</li>
                </ul>
              </div>
              <div className="px-5 py-4">
                <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-foreground">
                  What it does NOT prove
                </h3>
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-muted-foreground">
                  <li>
                    • {apiVerifyReport?.midnight_note ??
                      'Midnight verification rests on SEYVIXA’s signature (independent Midnight proof check is not implemented; issuer is simulated).'}
                  </li>
                  <li>• Test ADA has no monetary value; simulated LKR is not real money.</li>
                  <li>• Off-chain physical delivery or fiat bank settlement.</li>
                </ul>
              </div>
            </div>

            {/* Integrated Independent CLI Strip */}
            <div className="sx-no-print border-t border-border px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-foreground">
                    Independent Verification (Standalone CLI)
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Run this yourself; the UI did not run it. Zero API or database dependency.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('cli', cliCommand)}
                  aria-label="Copy independent verifier CLI command"
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-[var(--sx-brand)]"
                >
                  <CopyIcon copied={copiedField === 'cli'} />
                  {copiedField === 'cli' ? 'Copied command' : 'Copy verify command'}
                </button>
              </div>
              <pre className="mt-2.5 overflow-x-auto rounded-md bg-[#161618] px-3.5 py-2.5 font-mono text-[11px] leading-relaxed text-[#ecebe8]">
                <code>{cliCommand}</code>
              </pre>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
