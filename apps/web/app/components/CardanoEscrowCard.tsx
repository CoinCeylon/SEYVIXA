'use client';

import React from 'react';
import defaultSettlement from '../../mocks/settlement.json';
import FallbackBadge from './FallbackBadge';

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

interface CardanoEscrowCardProps {
  cardano?: CardanoEscrowItem;
}

// On-chain evidence from Task T6.5 for Escrow B (Preprod Refund demonstration)
const ESCROW_B_DATA = {
  status: 'REFUNDED',
  locked_amount_tada: '5.000000',
  lock_tx_id: '6f4a08b0560b968f09c954fdc3a2a6620ef3569f237eaf91f28f7770b8e069cd',
  lock_explorer_url: 'https://preprod.cardanoscan.io/transaction/6f4a08b0560b968f09c954fdc3a2a6620ef3569f237eaf91f28f7770b8e069cd',
  refund_tx_id: '150359ff81be188c48aeeefdc60ab8d81fc2c18d07a628e89f6244dfd2f619a3',
  refund_explorer_url: 'https://preprod.cardanoscan.io/transaction/150359ff81be188c48aeeefdc60ab8d81fc2c18d07a628e89f6244dfd2f619a3',
};

export default function CardanoEscrowCard({
  cardano = defaultSettlement.cardano as CardanoEscrowItem,
}: CardanoEscrowCardProps) {
  const [activeTab, setActiveTab] = React.useState<'escrowA' | 'escrowB'>('escrowA');

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-blue-500" />
            <h2 className="text-xl font-bold text-foreground">Cardano Preprod Escrow Settlement</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Conditional Aiken escrow validator enforcing release and refund conditions on Cardano testnet.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            CARDANO PREPROD LIVE
          </span>
        </div>
      </div>

      {/* Fallback Badge per Blueprint §13 */}
      <div>
        <FallbackBadge chain="cardano" level={cardano.level} className="w-full" />
      </div>

      {/* Persistent Warning */}
      <div className="p-3 rounded-lg border border-purple-500/20 bg-purple-500/5 text-purple-400 text-xs flex items-center gap-2">
        <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <span className="font-medium">Cardano testnet — test ADA has no monetary value</span>
      </div>

      {/* Script Details */}
      <div className="bg-muted/30 p-3.5 rounded-lg border border-border text-xs font-mono">
        <span className="text-muted-foreground block text-[11px] mb-1">Aiken Validator Script Address (Preprod):</span>
        <span className="text-foreground break-all select-all block">
          {cardano.script_address}
        </span>
      </div>

      {/* Escrow Tabs (Escrow A vs Escrow B) */}
      <div className="space-y-4">
        <div className="flex border-b border-border">
          <button
            onClick={() => setActiveTab('escrowA')}
            className={`px-4 py-2 text-xs font-semibold transition-colors border-b-2 -mb-px flex items-center gap-2 ${
              activeTab === 'escrowA'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Escrow A (Purchase Release)</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-500">
              RELEASED
            </span>
          </button>
          <button
            onClick={() => setActiveTab('escrowB')}
            className={`px-4 py-2 text-xs font-semibold transition-colors border-b-2 -mb-px flex items-center gap-2 ${
              activeTab === 'escrowB'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Escrow B (Refund Demo — T6.5)</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-blue-500/10 text-blue-500">
              REFUNDED
            </span>
          </button>
        </div>

        {/* Tab 1: Escrow A (Purchase Release) */}
        {activeTab === 'escrowA' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-muted/20 border border-border">
                <span className="text-muted-foreground block text-[11px] mb-1">Locked Collateral:</span>
                <span className="text-lg font-mono font-bold text-foreground">
                  {cardano.locked_amount_tada} tADA
                </span>
              </div>
              <div className="p-3 rounded-lg bg-muted/20 border border-border">
                <span className="text-muted-foreground block text-[11px] mb-1">Escrow Status:</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                  {cardano.status} (Supplier Paid)
                </span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {/* Lock Tx */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    Lock Transaction (UTxO Deposit)
                  </span>
                  <span className="font-mono text-[11px] text-foreground truncate max-w-sm block">
                    {cardano.lock_tx_id}
                  </span>
                </div>
                <a
                  href={cardano.lock_explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </div>

              {/* Release Tx */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground block">
                    Release Transaction (Buyer Authorized)
                  </span>
                  <span className="font-mono text-[11px] text-foreground truncate max-w-sm block">
                    {cardano.release_tx_id}
                  </span>
                </div>
                <a
                  href={cardano.release_explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-blue-500/10 text-blue-500 border border-blue-500/20">
                  {ESCROW_B_DATA.status} (Expired Deadline)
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
                  <span className="font-mono text-[11px] text-foreground truncate max-w-sm block">
                    {ESCROW_B_DATA.lock_tx_id}
                  </span>
                </div>
                <a
                  href={ESCROW_B_DATA.lock_explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
                  <span className="font-mono text-[11px] text-foreground truncate max-w-sm block">
                    {ESCROW_B_DATA.refund_tx_id}
                  </span>
                </div>
                <a
                  href={ESCROW_B_DATA.refund_explorer_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium shrink-0"
                >
                  View on CardanoScan
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
          <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Prototype Escrow Framing (Blueprint §6.7):
        </div>
        <p className="text-muted-foreground text-[11px]">
          This Aiken validator demonstrates <strong>buyer-controlled prototype escrow</strong> on Cardano testnet. The buyer wallet alone authorizes release or claims refund after the deadline. Real-world commercial production would require neutral attestors or multi-signature dispute resolution.
        </p>
      </div>
    </div>
  );
}
