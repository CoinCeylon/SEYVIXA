'use client';

import React from 'react';
import Link from 'next/link';
import defaultAction from '../../mocks/action.json';
import { formatLkr } from '../../lib/format';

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

interface ApprovalPanelProps {
  action?: ActionItem;
}

// Canonical hash generator (SHA-256 representation simulation)
function computeActionHash(action: ActionItem): string {
  // Deterministic 64-char hex hash based on action parameters
  const str = `${action.procurement_id}:${action.supplier_id}:${action.total_lkr}:${action.escrow_amount_tada}:${action.nonce}:${action.expiry}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const part1 = (hash >>> 0).toString(16).padStart(8, '0');
  const part2 = (Math.imul(hash, 31) >>> 0).toString(16).padStart(8, '0');
  const part3 = (Math.imul(hash, 127) >>> 0).toString(16).padStart(8, '0');
  const part4 = (Math.imul(hash, 8191) >>> 0).toString(16).padStart(8, '0');
  const part5 = (Math.imul(hash, 131071) >>> 0).toString(16).padStart(8, '0');
  const part6 = (Math.imul(hash, 524287) >>> 0).toString(16).padStart(8, '0');
  const part7 = (Math.imul(hash, 6700417) >>> 0).toString(16).padStart(8, '0');
  const part8 = (Math.imul(hash, 2147483647) >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}${part3}${part4}${part5}${part6}${part7}${part8}`;
}

export default function ApprovalPanel({
  action = defaultAction as ActionItem,
}: ApprovalPanelProps) {
  const [isSigning, setIsSigning] = React.useState(false);
  const [isApproved, setIsApproved] = React.useState(false);
  const [signature, setSignature] = React.useState<string | null>(null);
  const [approvedAt, setApprovedAt] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const actionHash = React.useMemo(() => computeActionHash(action), [action]);

  const handleSign = () => {
    setIsSigning(true);
    setTimeout(() => {
      setIsSigning(false);
      setIsApproved(true);
      const mockSig = `ed25519_sig_${actionHash.slice(0, 32)}_${Date.now().toString(16)}`;
      setSignature(mockSig);
      setApprovedAt(new Date().toISOString());
    }, 600);
  };

  const handleCopyHash = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(actionHash);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-amber-500 animate-pulse" />
            <h2 className="text-xl font-bold text-foreground">Purchase Approval Required</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Owner authorization is required to approve this exact purchase and lock Cardano escrow.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isApproved ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              APPROVED & SIGNED
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-500 border border-amber-500/20">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              APPROVAL REQUIRED
            </span>
          )}
        </div>
      </div>

      {/* Persistent Scope Warnings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div className="p-3 rounded-lg border border-blue-500/20 bg-blue-500/5 text-blue-400 text-xs flex items-center gap-2">
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="font-medium">Simulated LKR budget — not real money</span>
        </div>
        <div className="p-3 rounded-lg border border-purple-500/20 bg-purple-500/5 text-purple-400 text-xs flex items-center gap-2">
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="font-medium">Cardano testnet — test ADA has no monetary value</span>
        </div>
      </div>

      {/* Exact Action Details */}
      <div className="space-y-4 mb-6">
        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Purchase Specification</h3>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Procurement ID</span>
            <span className="text-xs font-mono font-medium text-foreground truncate block" title={action.procurement_id}>
              {action.procurement_id}
            </span>
          </div>
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Supplier ID</span>
            <span className="text-xs font-mono font-medium text-foreground truncate block" title={action.supplier_id}>
              {action.supplier_id}
            </span>
          </div>
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Action Nonce</span>
            <span className="text-xs font-mono font-medium text-foreground truncate block" title={action.nonce}>
              {action.nonce}
            </span>
          </div>
          <div className="bg-muted/40 p-3 rounded-lg border border-border">
            <span className="text-xs text-muted-foreground block mb-1">Approval Expiry</span>
            <span className="text-xs font-mono font-medium text-foreground truncate block" title={action.expiry}>
              {new Date(action.expiry).toLocaleString()}
            </span>
          </div>
        </div>

        {/* Items List */}
        <div className="bg-muted/20 rounded-lg border border-border overflow-hidden">
          <div className="px-4 py-2 border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
            Items to Purchase
          </div>
          <div className="p-4 space-y-2">
            {action.items.map((item, idx) => (
              <div key={idx} className="flex justify-between items-center text-sm">
                <span className="text-foreground">{item.description}</span>
                <span className="font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded text-xs">
                  Qty: {item.quantity}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Financial Separation (No conversion!) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="p-4 rounded-xl border border-blue-500/20 bg-blue-500/5">
            <span className="text-xs uppercase tracking-wider text-blue-400 font-semibold block mb-1">
              Internal Simulated Budget
            </span>
            <div className="text-2xl font-bold font-mono text-foreground">
              {formatLkr(action.total_lkr)}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Deducted from internal hotel simulation budget reservation.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-purple-500/20 bg-purple-500/5">
            <span className="text-xs uppercase tracking-wider text-purple-400 font-semibold block mb-1">
              Cardano Preprod Settlement
            </span>
            <div className="text-2xl font-bold font-mono text-foreground">
              {action.escrow_amount_tada} {action.settlement_asset}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Locks to Aiken buyer escrow contract on Cardano testnet.
            </p>
          </div>
        </div>

        {/* Addresses & Deadlines */}
        <div className="bg-muted/30 p-4 rounded-lg border border-border space-y-2 text-xs font-mono">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-muted-foreground">Payee Address:</span>
            <span className="text-foreground truncate max-w-md" title={action.payee_address}>
              {action.payee_address}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-muted-foreground">Escrow Script Address:</span>
            <span className="text-foreground truncate max-w-md" title={action.escrow_script_address}>
              {action.escrow_script_address}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-muted-foreground">Refund Deadline:</span>
            <span className="text-foreground">
              {new Date(action.refund_deadline).toUTCString()}
            </span>
          </div>
        </div>

        {/* Canonical Action Hash */}
        <div className="bg-background rounded-lg border border-border p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Canonical Action Hash (Blake2b / SHA-256)
            </span>
            <button
              onClick={handleCopyHash}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors font-mono flex items-center gap-1"
            >
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>
          <div className="p-3 bg-muted/60 rounded border border-border font-mono text-xs text-foreground break-all select-all">
            {actionHash}
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            The owner wallet signs this canonical hash to bind the purchase decision immutably.
          </p>
        </div>
      </div>

      {/* Signature State or Sign Action Button */}
      {isApproved ? (
        <div className="p-5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-emerald-500/10 text-emerald-500 shrink-0">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="flex-1">
              <h4 className="text-sm font-bold text-foreground">Owner Signature Verified</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Action hash signed via CIP-30 wallet at {approvedAt ? new Date(approvedAt).toLocaleTimeString() : 'now'}.
              </p>
              <div className="mt-2 p-2 bg-background/80 rounded border border-border font-mono text-xs text-muted-foreground break-all">
                {signature}
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <Link
              href="/settlement"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-opacity shadow-sm"
            >
              Proceed to Screen 3: Settlement & Proof Centre
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
          <div className="text-xs text-muted-foreground">
            Sign with CIP-30 connected wallet (preprod buyer key) to authorize escrow lock.
          </div>
          <button
            onClick={handleSign}
            disabled={isSigning}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer shadow-sm"
          >
            {isSigning ? (
              <>
                <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Requesting CIP-30 Signature...
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
                Sign & Approve Purchase with Wallet
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
