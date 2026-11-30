import React from 'react';
import MidnightCard from '../components/MidnightCard';
import CardanoEscrowCard from '../components/CardanoEscrowCard';
import ReceiptCard from '../components/ReceiptCard';

export default function SettlementPage() {
  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header */}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Settlement &amp; Proof Centre
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Screen 3: Inspect independent cryptographic evidence, zero-knowledge supplier eligibility proofs, on-chain Cardano escrow settlement, and verifiable receipts.
          </p>
        </div>

        {/* Screen 3 Component 1: Midnight Zero-Knowledge Verification (T9.7, T9.7b) */}
        <section aria-label="Midnight Verification">
          <MidnightCard />
        </section>

        {/* Screen 3 Component 2: Cardano Preprod Escrow Settlement */}
        <section aria-label="Cardano Escrow Settlement">
          <CardanoEscrowCard />
        </section>

        {/* Screen 3 Component 3: Cryptographic Verifiable Receipt & Tamper Test */}
        <section aria-label="Verifiable Receipt">
          <ReceiptCard />
        </section>
      </div>
    </div>
  );
}
