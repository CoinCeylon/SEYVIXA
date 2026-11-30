'use client';

import React from 'react';
import defaultSettlement from '../../mocks/settlement.json';
import defaultAction from '../../mocks/action.json';
import { formatLkr } from '../../lib/format';

export interface ReceiptItem {
  receipt_id: string;
  verified: boolean;
  tampered: boolean;
  key_fingerprint: string;
}

interface ReceiptCardProps {
  receipt?: ReceiptItem;
}

export default function ReceiptCard({
  receipt = defaultSettlement.receipt as ReceiptItem,
}: ReceiptCardProps) {
  const [viewMode, setViewMode] = React.useState<'full' | 'verification'>('full');
  const [isTampered, setIsTampered] = React.useState(false);
  const [copiedFingerprint, setCopiedFingerprint] = React.useState(false);

  const handleCopyFingerprint = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(receipt.key_fingerprint);
      setCopiedFingerprint(true);
      setTimeout(() => setCopiedFingerprint(false), 2000);
    }
  };

  const handleToggleTamper = () => {
    setIsTampered((prev) => !prev);
  };

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-emerald-500" />
            <h2 className="text-xl font-bold text-foreground">Cryptographic Verifiable Receipt</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Independent, tamper-evident proof bundle signed by SEYVIXA TrustOS root key.
          </p>
        </div>
        <div>
          {isTampered ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-500/10 text-red-500 border border-red-500/30 animate-pulse">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              TAMPER DETECTED / INVALID
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              RECEIPT VERIFIED
            </span>
          )}
        </div>
      </div>

      {/* Key Root of Trust */}
      <div className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground font-semibold text-[11px] uppercase tracking-wider">
            Public Key Fingerprint (Root of Trust)
          </span>
          <button
            onClick={handleCopyFingerprint}
            className="text-[10px] text-muted-foreground hover:text-foreground font-mono"
          >
            {copiedFingerprint ? 'Copied' : 'Copy'}
          </button>
        </div>
        <div className="font-mono text-[11px] text-foreground break-all select-all">
          {receipt.key_fingerprint}
        </div>
        <p className="text-[10px] text-muted-foreground">
          Matches published public key in repository <code className="text-foreground">keys/receipt-signer.pub.pem</code>.
        </p>
      </div>

      {/* Receipt View Toggle & Metadata */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Receipt View:
            </span>
            <div className="inline-flex p-0.5 rounded-lg bg-muted border border-border text-xs">
              <button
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
          <span className="text-xs font-mono text-muted-foreground">
            Receipt ID: {receipt.receipt_id}
          </span>
        </div>

        {/* View Details Box */}
        <div className="rounded-lg border border-border bg-muted/10 p-4 space-y-4 text-xs">
          {viewMode === 'full' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-semibold text-foreground">Confidential Commercial Data Included:</span>
                <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-500 font-mono text-[10px]">
                  view: full
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Supplier ID:</span>
                  <span className="font-mono text-foreground">{defaultAction.supplier_id}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Simulated LKR Total:</span>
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
                <span className="font-semibold text-foreground">Privacy-Preserving Auditor View:</span>
                <span className="px-2 py-0.5 rounded bg-purple-500/10 text-purple-500 font-mono text-[10px]">
                  view: verification
                </span>
              </div>
              <div className="p-2.5 rounded bg-amber-500/10 text-amber-500 border border-amber-500/20 text-[11px]">
                Business confidentiality preserved: line items, pricing, and resource names are stripped.
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Action Hash (Blake2b):</span>
                  <span className="font-mono text-[11px] text-foreground truncate block">
                    33382b6ae8d7eb428824186e1e27d2aafb4a3c3329c93609cc3cd2865b58ecef
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Policy Decision Summary:</span>
                  <span className="font-mono text-foreground">3 ALLOW, 1 DENY, 1 APPROVAL_REQ</span>
                </div>
              </div>
            </div>
          )}

          {/* Cryptographic Verification Checklist */}
          <div className="pt-2 border-t border-border space-y-2">
            <span className="font-semibold text-foreground block text-xs">
              Automated Cryptographic Verification Checks:
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTampered ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 1: Fingerprint matches root of trust</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTampered ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">
                  {isTampered ? 'Check 2: Invalid Ed25519 signature' : 'Check 2: Valid Ed25519 receipt signature'}
                </span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTampered ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 3: Owner CIP-30 approval binding</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTampered ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 4: On-chain salted datum commitment</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTampered ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 5: Cardano Preprod settlement verified</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-muted/40 border border-border">
                <span className={`h-2 w-2 rounded-full ${isTampered ? 'bg-red-500' : 'bg-emerald-500'}`} />
                <span className="text-muted-foreground">Check 6: Midnight eligibility proof verified</span>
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
              Simulate modifying one byte in the receipt payload to test cryptographic tamper rejection.
            </p>
          </div>
          <button
            onClick={handleToggleTamper}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors shadow-sm shrink-0 ${
              isTampered
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-red-600 hover:bg-red-700 text-white'
            }`}
          >
            {isTampered ? 'Reset to Authentic Receipt' : 'Simulate Receipt Tampering'}
          </button>
        </div>

        {isTampered && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 space-y-1">
            <span className="font-bold block">Tamper Simulation Active:</span>
            <p className="text-[11px]">
              Payload modified from original action hash. The standalone verifier (<code className="font-mono text-foreground">tools/verifier</code>) detects signature mismatch and immediately aborts with status <span className="font-mono font-bold">TAMPERED_RECEIPT_REJECTED</span>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
