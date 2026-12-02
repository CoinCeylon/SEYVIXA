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
      void navigator.clipboard.writeText(activeFingerprint);
      setCopiedFingerprint(true);
      setTimeout(() => setCopiedFingerprint(false), 2000);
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

  if (!isMockData) return <div className="rounded-xl border bg-white p-6 space-y-3">
    <h2>Stored verification receipt</h2>
    <p>Receipt ID: {receipt.receipt_id}</p>
    <p>Trusted fingerprint: {PUBLISHED_RECEIPT_KEY_FINGERPRINT}</p>
    <button type="button" disabled={isVerifyingApi} onClick={handleVerifyViaGateway}>Verify stored receipt</button>
    <p role="status">{apiVerifyReport ? apiVerifyReport.verdict : 'Not checked'}</p>
    {apiVerifyError && <p role="alert">{apiVerifyError.code}: {apiVerifyError.message}</p>}
    {apiVerifyReport && <><p>{apiVerifyReport.midnight_note}</p><ul>{apiVerifyReport.checks.map(c => <li key={c.check}>Check {c.check}: {c.status} — {c.message}</li>)}</ul></>}
  </div>;

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-emerald-500" />
            <h2 className="text-xl font-bold text-foreground">Cryptographic Verifiable Receipt</h2>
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
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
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
            className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 disabled:opacity-50 shrink-0"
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
                    ? 'bg-background text-foreground shadow-sm'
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
                    ? 'bg-background text-foreground shadow-sm'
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
      <div className="p-4 rounded-xl border border-border bg-muted/30 space-y-3">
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
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors shadow-sm shrink-0 ${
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
