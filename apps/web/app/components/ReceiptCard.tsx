'use client';

import React, { useEffect, useId, useState } from 'react';
import defaultSettlement from '../../mocks/settlement.json';
import defaultAction from '../../mocks/action.json';
import { formatLkr } from '../../lib/format';
import {
  PUBLISHED_RECEIPT_KEY_FINGERPRINT,
  buildIndependentVerifierCliCommand,
  computeBrowserActionHashHex,
  getReceiptVerification,
  type VerifyReceiptApiResponse,
} from '../../lib/dv3-flows';

export interface ReceiptItem {
  receipt_id: string;
  verified: boolean;
  tampered: boolean;
  key_fingerprint: string;
}

export interface ReceiptCardProps {
  receipt?: ReceiptItem;
  isMockData?: boolean;
}

export default function ReceiptCard({
  receipt = defaultSettlement.receipt as ReceiptItem,
  isMockData = true,
}: ReceiptCardProps) {
  const receiptIdInputId = useId();

  const [viewMode, setViewMode] = useState<'full' | 'verification'>('full');
  const [receiptIdInput, setReceiptIdInput] = useState<string>(receipt.receipt_id);
  const [isVerifyingApi, setIsVerifyingApi] = useState<boolean>(false);
  const [apiVerifyReport, setApiVerifyReport] = useState<VerifyReceiptApiResponse | null>(null);
  const [apiVerifyError, setApiVerifyError] = useState<{ code: string; message: string } | null>(null);
  const [isTamperedDemo, setIsTamperedDemo] = useState<boolean>(false);
  const [copiedFingerprint, setCopiedFingerprint] = useState<boolean>(false);
  const [copiedReceiptId, setCopiedReceiptId] = useState<boolean>(false);
  const [copiedCli, setCopiedCli] = useState<boolean>(false);
  const [mockActionSha256, setMockActionSha256] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    void computeBrowserActionHashHex(defaultAction as unknown as Record<string, unknown>).then((hex) => {
      if (!cancelled) setMockActionSha256(hex);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFingerprint = isMockData ? PUBLISHED_RECEIPT_KEY_FINGERPRINT : receipt.key_fingerprint;

  const handleCopyFingerprint = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(activeFingerprint || PUBLISHED_RECEIPT_KEY_FINGERPRINT);
      setCopiedFingerprint(true);
      setTimeout(() => setCopiedFingerprint(false), 2000);
    }
  };

  const handleCopyReceiptId = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(receipt.receipt_id);
      setCopiedReceiptId(true);
      setTimeout(() => setCopiedReceiptId(false), 2000);
    }
  };

  const handleVerifyViaGateway = async () => {
    setIsVerifyingApi(true);
    setApiVerifyError(null);
    setIsTamperedDemo(false);
    try {
      const report = await getReceiptVerification(receiptIdInput.trim());
      setApiVerifyReport(report);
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

  const handleToggleTamper = () => {
    setIsTamperedDemo((prev) => !prev);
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

  const handleCopyCliCommand = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      const id = apiVerifyReport?.receipt_id ?? receiptIdInput;
      void navigator.clipboard.writeText(buildIndependentVerifierCliCommand(id));
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 2000);
    }
  };

  const displayedVerdict = isTamperedDemo
    ? 'REJECTED'
    : apiVerifyReport
    ? apiVerifyReport.verdict
    : receipt.verified
    ? 'VERIFIED'
    : 'REJECTED';

  if (!isMockData) {
    const liveVerdict = apiVerifyReport?.verdict ?? null;
    const passedCount = apiVerifyReport ? apiVerifyReport.checks.filter((c) => c.status === 'pass').length : 0;
    const totalChecks = apiVerifyReport?.checks.length ?? 6;
    const offlineChecks =
      apiVerifyReport?.verification_breakdown?.offline_checks ??
      apiVerifyReport?.checks.filter((c) => c.check === 1 || c.check === 2) ??
      [];
    const onlineChecks =
      apiVerifyReport?.verification_breakdown?.online_chain_checks ??
      apiVerifyReport?.checks.filter((c) => c.check >= 3 && c.check <= 5) ??
      [];
    const midnightCheck = apiVerifyReport?.checks.find((c) => c.check === 6) ?? null;

    const accentBarClass =
      liveVerdict === 'VERIFIED'
        ? 'from-[#61308C] via-indigo-600 to-emerald-500'
        : liveVerdict === 'REJECTED'
          ? 'from-red-600 via-rose-500 to-red-700'
          : liveVerdict === 'UNVERIFIABLE'
            ? 'from-amber-500 via-orange-500 to-amber-600'
            : 'from-[#61308C] via-purple-600 to-indigo-500';

    const statusBadgeClass =
      liveVerdict === 'VERIFIED'
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : liveVerdict === 'REJECTED'
          ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          : liveVerdict === 'UNVERIFIABLE'
            ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            : 'border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300';

    const checkIcon = (status: string) => {
      if (status === 'pass') {
        return (
          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M16.704 5.29a1 1 0 010 1.42l-7.25 7.25a1 1 0 01-1.414 0l-3.25-3.25a1 1 0 111.414-1.42l2.543 2.544 6.543-6.544a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          </span>
        );
      }
      if (status === 'fail') {
        return (
          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </span>
        );
      }
      return (
        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 6a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 6zm0 9a1 1 0 100-2 1 1 0 000 2z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      );
    };

    const cliCommand = buildIndependentVerifierCliCommand(apiVerifyReport?.receipt_id ?? receipt.receipt_id);

    return (
      <article className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        {/* Top Cryptographic Security Stripe */}
        <div className={`h-1.5 w-full bg-gradient-to-r ${accentBarClass}`} />

        {/* Certificate Header */}
        <div className="p-6 sm:p-7 flex flex-col lg:flex-row lg:items-start justify-between gap-5 border-b border-dashed border-slate-200 dark:border-slate-800">
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#61308C] dark:text-purple-300">
              <span className="inline-flex h-2 w-2 rounded-full bg-[#61308C] dark:bg-purple-400" />
              <span>SEYVIXA TrustOS · receipt.v0 · Cryptographic Audit Voucher</span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Stored verification receipt
            </h2>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Receipt ID</span>
              <code className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1 font-mono text-xs text-slate-900 dark:text-slate-100 break-all select-all">
                {receipt.receipt_id}
              </code>
              <button
                type="button"
                onClick={handleCopyReceiptId}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {copiedReceiptId ? 'Copied' : 'Copy ID'}
              </button>
            </div>
          </div>

          {/* Right Verdict Seal & Action Controls */}
          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
            <div
              role="status"
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold tracking-wide ${statusBadgeClass}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  liveVerdict === 'VERIFIED'
                    ? 'bg-emerald-500'
                    : liveVerdict === 'REJECTED'
                      ? 'bg-red-500'
                      : liveVerdict === 'UNVERIFIABLE'
                        ? 'bg-amber-500'
                        : 'bg-slate-400'
                }`}
              />
              <span>{liveVerdict ? liveVerdict : 'Not checked'}</span>
              {apiVerifyReport && (
                <span className="font-mono text-[11px] opacity-80">
                  ({passedCount}/{totalChecks})
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isVerifyingApi}
                onClick={handleVerifyViaGateway}
                className="inline-flex items-center gap-2 rounded-lg bg-[#61308C] hover:bg-[#4e2670] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50"
              >
                {isVerifyingApi ? 'Verifying 6 checks...' : 'Verify stored receipt'}
              </button>
              {apiVerifyReport?.verification_receipt && (
                <button
                  type="button"
                  onClick={handleDownloadVerificationReceipt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition-colors"
                >
                  Download JSON
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Cryptographic Root-of-Trust Metadata Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 bg-slate-50/70 dark:bg-slate-950/40 px-6 sm:px-7 py-4 border-b border-dashed border-slate-200 dark:border-slate-800">
          <div className="lg:col-span-8 space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Trusted Ed25519 Key Fingerprint (SHA-256)
              </span>
              <button
                type="button"
                onClick={handleCopyFingerprint}
                className="text-[11px] font-mono text-[#61308C] dark:text-purple-300 hover:underline"
              >
                {copiedFingerprint ? 'Copied fingerprint' : 'Copy fingerprint'}
              </button>
            </div>
            <p className="font-mono text-xs text-slate-900 dark:text-slate-100 break-all select-all">
              {PUBLISHED_RECEIPT_KEY_FINGERPRINT}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pinned in <code className="font-mono text-slate-700 dark:text-slate-300">keys/receipt-signing-public.json</code> · kid{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">{PUBLISHED_RECEIPT_KEY_FINGERPRINT.slice(0, 16)}</code>
            </p>
          </div>

          <div className="lg:col-span-4 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-5 flex flex-col justify-center space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Schema</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">receipt.v0</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Disclosure View</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">
                {apiVerifyReport?.view ?? 'verification'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Settlement Chain</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">Cardano Preprod</span>
            </div>
          </div>
        </div>

        {/* Verification Error Banner */}
        {apiVerifyError && (
          <div className="px-6 sm:px-7 pt-5">
            <div
              role="alert"
              className="rounded-xl border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-xs text-red-900 dark:text-red-200"
            >
              <div className="font-semibold">
                Verification failed — <code className="font-mono">{apiVerifyError.code}</code>
              </div>
              <p className="mt-1 opacity-90">{apiVerifyError.message}</p>
            </div>
          </div>
        )}

        {/* Six-Check Verification Ledger */}
        <div className="p-6 sm:p-7 space-y-5">
          {!apiVerifyReport ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 px-5 py-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Ready for 6-Check Cryptographic &amp; On-Chain Verification
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                Click <strong className="text-slate-700 dark:text-slate-200">Verify stored receipt</strong> to validate the pinned Ed25519 signature, owner CIP-30 COSE_Sign1 approval, Cardano Preprod lock datum, salted action commitment, and settlement transaction.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Two-Column Offline vs Online Proof Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Layer 1: Offline Signature Proofs */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Offline Cryptographic Proofs
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">Checks 1–2</span>
                  </div>
                  <ul className="space-y-3">
                    {offlineChecks.map((c) => (
                      <li key={c.check} className="flex items-start gap-2.5 text-xs">
                        {checkIcon(c.status)}
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              Check {c.check}
                            </span>
                            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              · {c.status}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                            {c.message}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Layer 2: On-Chain Cardano Preprod Proofs */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      On-Chain Cardano Preprod Proofs
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">Checks 3–5</span>
                  </div>
                  <ul className="space-y-3">
                    {onlineChecks.map((c) => (
                      <li key={c.check} className="flex items-start gap-2.5 text-xs">
                        {checkIcon(c.status)}
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              Check {c.check}
                            </span>
                            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              · {c.status}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                            {c.message}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              {/* Layer 3: Midnight Eligibility Reference (Check 6 — Honest Disclosure) */}
              <section className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex items-start gap-3 text-xs">
                {checkIcon(midnightCheck?.status ?? 'pass')}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold uppercase tracking-wider text-amber-950 dark:text-amber-200 text-[11px]">
                      Midnight Eligibility Reference (Check 6)
                    </h3>
                    {midnightCheck && (
                      <span className="font-mono text-[11px] text-amber-800 dark:text-amber-300">
                        · {midnightCheck.status}
                      </span>
                    )}
                  </div>
                  <p className="text-amber-900 dark:text-amber-200/90 leading-relaxed">
                    {apiVerifyReport.midnight_note}
                  </p>
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Tear-Off Independent Auditor CLI Footer */}
        <div className="border-t border-dashed border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 px-6 sm:px-7 py-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Independent Zero-Trust CLI Verifier (No Trust in SEYVIXA Server)
            </span>
            <button
              type="button"
              onClick={handleCopyCliCommand}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-mono text-slate-200 hover:bg-slate-800 transition-colors"
            >
              {copiedCli ? 'Copied CLI' : 'Copy CLI Command'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-black/40 border border-slate-800 px-3 py-2 font-mono text-[11px] text-emerald-300 select-all">
            <code>{cliCommand}</code>
          </pre>
        </div>
      </article>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-emerald-500" />
            <h2 className="text-base font-semibold text-foreground">Cryptographic Verifiable Receipt</h2>
            {!apiVerifyReport && isMockData && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                MOCK RECEIPT PREVIEW
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Signed receipt (v0 prototype format) verified against the pinned Ed25519 key and Cardano Preprod state.
          </p>
        </div>
        <div>
          {displayedVerdict === 'REJECTED' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-500/10 text-red-600 border border-red-500/30">
              VERDICT: REJECTED {isTamperedDemo ? '(TAMPER SIMULATION)' : ''}
            </span>
          ) : displayedVerdict === 'UNVERIFIABLE' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700 border border-amber-500/30">
              VERDICT: UNVERIFIABLE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30">
              VERDICT: VERIFIED {apiVerifyReport ? '(LIVE API)' : '(MOCK PREVIEW)'}
            </span>
          )}
        </div>
      </div>

      {/* Key Root of Trust */}
      <div className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground font-semibold text-[11px] uppercase tracking-wider">
            Published SEYVIXA Receipt Key Fingerprint (SHA-256)
          </span>
          <button
            type="button"
            onClick={handleCopyFingerprint}
            className="text-[10px] text-muted-foreground hover:text-foreground font-mono"
          >
            {copiedFingerprint ? 'Copied' : 'Copy'}
          </button>
        </div>
        <div className="font-mono text-[11px] text-foreground break-all select-all">
          {activeFingerprint}
        </div>
        <p className="text-[10px] text-muted-foreground">
          Pinned in <code className="text-foreground">keys/receipt-signing-public.json</code> (kid{' '}
          <code className="text-foreground">{activeFingerprint.slice(0, 16)}</code>). Receipts carry{' '}
          <code className="text-foreground">kid</code> only and never embed a public key.
        </p>
      </div>

      {/* Live Gateway Convenience Verify Control (`GET /api/receipts/:id/verify`, T8.6 / T9.3) */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <label htmlFor={receiptIdInputId} className="block font-semibold text-slate-800 mb-1">
              Verify Stored Receipt via Gateway (<code className="font-mono">GET /api/receipts/:id/verify</code>)
            </label>
            <input
              id={receiptIdInputId}
              name="receipt_id"
              type="text"
              value={receiptIdInput}
              onChange={(e) => setReceiptIdInput(e.target.value)}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
            />
          </div>
          <button
            type="button"
            onClick={handleVerifyViaGateway}
            disabled={isVerifyingApi || !receiptIdInput.trim()}
            className="px-4 py-2 rounded-md bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50 shrink-0"
          >
            {isVerifyingApi ? 'Verifying Receipt...' : 'Verify Receipt via API'}
          </button>
        </div>
        <p className="text-[11px] text-slate-600">
          Convenience check using the server&apos;s configured fingerprint. Independent verification remains the standalone CLI:{' '}
          <code className="font-mono">pnpm --filter @seyvixa/verifier verify -- &lt;receipt.json&gt; --trusted-fingerprint {PUBLISHED_RECEIPT_KEY_FINGERPRINT}</code>
        </p>

        {apiVerifyError && (
          <div role="alert" className="p-3 rounded-lg border border-red-300 bg-red-50 text-red-900 space-y-0.5">
            <div className="font-bold">
              Verify Route Error — Code: <code className="font-mono">{apiVerifyError.code}</code>
            </div>
            <p className="text-red-800">{apiVerifyError.message}</p>
          </div>
        )}

        {apiVerifyReport && (
          <div role="status" className="p-3 rounded-lg border border-slate-300 bg-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-900">
                Live API Verdict: <code className="font-mono">{apiVerifyReport.verdict}</code> (view: {apiVerifyReport.view})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {apiVerifyReport.verification_receipt && (
                  <button
                    type="button"
                    onClick={handleDownloadVerificationReceipt}
                    className="px-3 py-1 rounded border border-slate-300 bg-slate-900 text-white font-semibold text-[11px] hover:bg-slate-800"
                  >
                    Download Signed Receipt JSON
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyCliCommand}
                  className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-800 font-medium text-[11px] hover:bg-slate-50"
                >
                  {copiedCli ? 'Copied CLI Command' : 'Copy Independent CLI Command'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50 space-y-1">
                <div className="font-semibold text-slate-900">Offline Signature Verification (Checks 1–2)</div>
                <ul className="space-y-1">
                  {(apiVerifyReport.verification_breakdown?.offline_checks ??
                    apiVerifyReport.checks.filter((c) => c.check === 1 || c.check === 2)
                  ).map((c) => (
                    <li key={c.check} className="font-mono text-slate-800">
                      [{c.status}] Check {c.check} ({c.name}): {c.message}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50 space-y-1">
                <div className="font-semibold text-slate-900">Online Cardano Preprod Verification (Checks 3–5)</div>
                <ul className="space-y-1">
                  {(apiVerifyReport.verification_breakdown?.online_chain_checks ??
                    apiVerifyReport.checks.filter((c) => c.check >= 3 && c.check <= 5)
                  ).map((c) => (
                    <li key={c.check} className="font-mono text-slate-800">
                      [{c.status}] Check {c.check} ({c.name}): {c.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="p-2.5 rounded border border-amber-200 bg-amber-50/70 text-[11px] space-y-1">
              <div className="font-semibold text-amber-950">Midnight Reference (Check 6)</div>
              <p className="text-amber-900">{apiVerifyReport.midnight_note}</p>
            </div>
          </div>
        )}
      </div>

      {/* Receipt View Toggle & Metadata */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Receipt View Preview:
            </span>
            <div className="inline-flex p-0.5 rounded-lg bg-muted border border-border text-xs">
              <button
                type="button"
                onClick={() => setViewMode('full')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  viewMode === 'full'
                    ? 'bg-background text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Full View (Owner)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('verification')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  viewMode === 'verification'
                    ? 'bg-background text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Verification View (Public Auditor)
              </button>
            </div>
          </div>
          <span className="text-xs font-mono text-muted-foreground">Receipt ID: {receiptIdInput}</span>
        </div>

        {/* View Details Box */}
        <div className="rounded-lg border border-border bg-muted/10 p-4 space-y-4 text-xs">
          {viewMode === 'full' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-semibold text-foreground">
                  Full View Preview {isMockData ? '(Mock Fixture)' : ''}:
                </span>
                <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 font-mono text-[10px]">
                  view: full
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Supplier ID:</span>
                  <span className="font-mono text-foreground">{defaultAction.supplier_id}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Simulated LKR Total (Not Real Money):</span>
                  <span className="font-mono font-semibold text-foreground">
                    {formatLkr(defaultAction.total_lkr)}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px] mb-1">Purchased Line Items:</span>
                <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                  {defaultAction.items.map((i, idx) => (
                    <li key={idx}>
                      <span className="text-foreground">{i.description}</span> (Qty: {i.quantity})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-semibold text-foreground">Privacy-Minimised Verification View:</span>
                <span className="px-2 py-0.5 rounded bg-purple-500/10 text-purple-600 font-mono text-[10px]">
                  view: verification
                </span>
              </div>
              <div className="p-2.5 rounded bg-amber-500/10 text-amber-800 border border-amber-500/20 text-[11px]">
                Business confidentiality preserved: <code className="font-mono">approved_action</code>, line items, simulated LKR totals, and resource names are omitted.
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-muted-foreground block text-[11px]">
                    Action Hash (SHA-256{isMockData ? ', Mock Fixture' : ''}):
                  </span>
                  <span className="font-mono text-[11px] text-foreground break-all block">
                    {mockActionSha256 || 'Computing SHA-256...'}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Policy Summary (Counts Only):</span>
                  <span className="font-mono text-foreground">2 ALLOW, 1 DENY, 1 APPROVAL_REQUIRED</span>
                </div>
              </div>
            </div>
          )}

          {/* Honest 6-Check Summary (Blueprint §6.8) */}
          <div className="pt-2 border-t border-border space-y-2">
            <span className="font-semibold text-foreground block text-xs">
              Blueprint §6.8 Six-Check Structure:
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTamperedDemo ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">
                  {isTamperedDemo
                    ? 'Check 1: Ed25519 signature mismatch (REJECTED)'
                    : 'Check 1: Pinned key fingerprint, schema & signature'}
                </span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTamperedDemo ? 'bg-slate-400' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 2: CIP-30 COSE_Sign1 owner approval &amp; buyer binding</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTamperedDemo ? 'bg-slate-400' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 3: Confirmed Preprod lock UTxO &amp; inline datum</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTamperedDemo ? 'bg-slate-400' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 4: Salted SHA-256 action commitment match</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTamperedDemo ? 'bg-slate-400' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 5: Confirmed release/refund spend &amp; signer</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTamperedDemo ? 'bg-slate-400' : 'bg-amber-500'}`} />
                <span className="text-muted-foreground">
                  Check 6: Midnight reference (attested by SEYVIXA signature; simulated issuer)
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Tamper Demonstration Box (P0-7 Tamper Test) */}
      <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Interactive Tamper Demonstration (P0-7)
            </h4>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Demonstrates altering one receipt field without the server private key — Check 1 rejects immediately with <code className="font-mono">REJECTED</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleToggleTamper}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors shrink-0 ${
              isTamperedDemo
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                : 'bg-red-700 hover:bg-red-800 text-white'
            }`}
          >
            {isTamperedDemo ? 'Reset to Untampered Preview' : 'Simulate Receipt Tampering (P0-7)'}
          </button>
        </div>

        {isTamperedDemo && (
          <div role="alert" className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 space-y-1">
            <span className="font-bold block">Client Tamper Simulation Active — Verdict: REJECTED</span>
            <p className="text-[11px]">
              Modifying <code className="font-mono">locked_lovelace</code> or <code className="font-mono">total_lkr</code> invalidates the Ed25519 signature over canonical JSON. Run <code className="font-mono">node tools/verifier/tamper/tamper-receipt.ts</code> to execute the real CLI tamper check.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
