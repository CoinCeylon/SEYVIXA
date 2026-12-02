'use client';

import React from 'react';

export type ChainType = 'midnight' | 'cardano';
export type FallbackLevel = 1 | 2 | 3;

interface FallbackBadgeProps {
  chain: ChainType;
  level: FallbackLevel;
  className?: string;
}

interface LevelDetails {
  title: string;
  badgeLabel: string;
  demonstrates: string;
  mustNotClaim: string;
}

const FALLBACK_SPECS: Record<ChainType, Record<FallbackLevel, LevelDetails>> = {
  midnight: {
    1: {
      title: 'Midnight Level 1 (Target)',
      badgeLabel: 'Midnight eligibility proof (simulated issuer)',
      demonstrates: 'A private proof of the SEYVIXA eligibility claim against a simulated issuer',
      mustNotClaim: 'Real-world supplier eligibility',
    },
    2: {
      title: 'Midnight Level 2',
      badgeLabel: 'Midnight toolchain demo (example contract). Supplier eligibility is simulated.',
      demonstrates: 'The Midnight toolchain and selective-disclosure idea only',
      mustNotClaim: 'A SEYVIXA Midnight integration or a verified supplier eligibility claim',
    },
    3: {
      title: 'Midnight Level 3',
      badgeLabel: 'Eligibility simulated. Midnight integration incomplete.',
      demonstrates: 'Workflow only',
      mustNotClaim: 'Any Midnight verification',
    },
  },
  cardano: {
    1: {
      title: 'Cardano Level 1 (Target)',
      badgeLabel: 'Cardano testnet escrow (buyer-controlled prototype)',
      demonstrates: 'Conditional escrow enforced by the validator on Cardano preprod',
      mustNotClaim: 'Delivery verification, neutral or trustless escrow, or dispute resolution',
    },
    2: {
      title: 'Cardano Level 2',
      badgeLabel: 'Buyer-controlled conditional release. Refund not enforced on-chain.',
      demonstrates: 'Conditional release only',
      mustNotClaim: 'Refund protection or full conditional settlement',
    },
    3: {
      title: 'Cardano Level 3',
      badgeLabel: 'Testnet anchoring only. Not escrow.',
      demonstrates: 'A testnet anchoring record only. Metadata cannot be enforced by a validator.',
      mustNotClaim: 'Escrow, locked funds, conditional settlement, or enforceable release or refund',
    },
  },
};

export default function FallbackBadge({ chain, level, className = '' }: FallbackBadgeProps) {
  const spec = FALLBACK_SPECS[chain]?.[level];

  if (!spec) return null;

  const isLevel1 = level === 1;
  const colorClasses = isLevel1
    ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
    : level === 2
    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
    : 'bg-red-500/10 text-red-400 border-red-500/30';

  return (
    <div className={`inline-flex flex-col gap-1 p-2.5 rounded-lg border text-xs font-mono ${colorClasses} ${className}`}>
      <div className="flex items-center gap-2">
        <span className="font-bold uppercase tracking-wider">{spec.title}</span>
        <span className="opacity-70">|</span>
        <span className="font-semibold">{spec.badgeLabel}</span>
      </div>
      <div className="text-[11px] opacity-80">
        <span className="font-medium">Demonstrates:</span> {spec.demonstrates}
      </div>
      <div className="text-[10px] opacity-70 italic">
        <span className="font-medium">Boundary:</span> Never claims {spec.mustNotClaim}
      </div>
    </div>
  );
}
