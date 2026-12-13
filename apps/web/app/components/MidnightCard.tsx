'use client';

import React from 'react';
import {
  MIDNIGHT_LEVEL_1_UI_LABEL,
  MIDNIGHT_LEVEL_2_UI_LABEL,
  type MidnightVerificationEvidence,
} from '@seyvixa/shared';
import defaultSettlement from '../../mocks/settlement.json';
import FallbackBadge from './FallbackBadge';
import { ProofDetailsPanel } from './ui/Primitives';

export interface MidnightData {
  level: 1 | 2 | 3;
  fallback_label: string;
  supplier_id: string;
  supplier_name?: string | null;
  issuer_ref: string;
  credential_expiry?: string | null;
  verification_date: string;
  challenge_nonce: string;
  preview_tx_hash?: string | null;
  contract_address?: string | null;
  failure_reason?: string | null;
  is_verified: boolean;
}

interface MidnightCardProps {
  data?: MidnightData;
  evidence?: MidnightVerificationEvidence;
  isMockData?: boolean;
}

export default function MidnightCard({
  data = defaultSettlement.midnight as MidnightData,
  evidence,
  isMockData = true,
}: MidnightCardProps) {
  const [copiedNonce, setCopiedNonce] = React.useState(false);

  const resolved: MidnightData = evidence
    ? {
        level: evidence.verification_level,
        fallback_label: evidence.verification_level_label,
        supplier_id: evidence.supplier_id,
        supplier_name: evidence.supplier_name,
        issuer_ref: evidence.credential_issuer,
        credential_expiry: evidence.credential_expiry,
        verification_date: evidence.verified_at,
        challenge_nonce: evidence.challenge_nonce,
        preview_tx_hash: evidence.preview_tx_hash,
        contract_address: evidence.contract_address,
        failure_reason: evidence.failure_reason,
        is_verified: evidence.valid,
      }
    : data;

  const honestLevelLabel =
    resolved.level === 1 ? MIDNIGHT_LEVEL_1_UI_LABEL : MIDNIGHT_LEVEL_2_UI_LABEL;

  const handleCopyNonce = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(resolved.challenge_nonce);
      setCopiedNonce(true);
      setTimeout(() => setCopiedNonce(false), 2000);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-3 w-3 rounded-full bg-indigo-500" />
            <h2 className="text-base font-semibold text-foreground">Supplier eligibility check</h2>
            {isMockData && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                MOCK FIXTURE (SIMULATED ISSUER)
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {resolved.level === 1
              ? 'Privacy-preserving supplier eligibility verification via Compact zero-knowledge proof on Midnight Preview.'
              : 'Midnight toolchain demo (example contract). Supplier eligibility is simulated; no real proof is verified here.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${
              resolved.level === 1
                ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30'
                : 'bg-amber-500/10 text-amber-800 border-amber-500/30'
            }`}
          >
            {honestLevelLabel}
          </span>
          {resolved.is_verified ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              {resolved.level === 1 ? 'PROOF VERIFIED' : 'ELIGIBLE (SIMULATED)'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-500/10 text-red-500 border border-red-500/20">
              VERIFICATION FAILED
            </span>
          )}
        </div>
      </div>

      {/* Fallback Badge per Blueprint §13 */}
      <div>
        <FallbackBadge chain="midnight" level={resolved.level} className="w-full" />
      </div>

      {/* Failure Reason Alert */}
      {!resolved.is_verified && resolved.failure_reason && (
        <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
          <strong>Failure Reason:</strong> {resolved.failure_reason}
        </div>
      )}

      {/* Two-Column Privacy Panel (T9.7b, Blueprint §6.6) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">
            {resolved.level === 1 ? 'Zero-Knowledge Privacy Disclosure' : 'Privacy design (intended, not enforced in this demo)'}
          </h3>
          <span className="text-xs text-muted-foreground">Blueprint §6.6 Classification</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Public: What the verifier learns */}
          <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
            <div className="flex items-center gap-2 border-b border-border pb-2">
              <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                The Verifier Learns (Public Inputs &amp; Result)
              </h4>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <span className="text-muted-foreground block text-[11px]">Supplier Identity (Evaluated Subject):</span>
                <span className="font-mono text-foreground break-all">
                  {resolved.supplier_name ? `${resolved.supplier_name} (${resolved.supplier_id})` : resolved.supplier_id}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Credential Issuer:</span>
                <span className="font-medium text-foreground">{resolved.issuer_ref}</span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Credential Expiry:</span>
                <span className="font-mono text-foreground">
                  {resolved.credential_expiry
                    ? new Date(resolved.credential_expiry).toUTCString()
                    : resolved.level === 1
                      ? 'Shielded in ZK witness (verified unexpired in-circuit)'
                      : 'Not disclosed'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px]">Verification Level:</span>
                <span className="font-mono font-semibold text-foreground">{honestLevelLabel}</span>
              </div>
              <div className="pt-1">
                <span className="text-muted-foreground block text-[11px]">Verification Result:</span>
                {resolved.is_verified ? (
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    VALID (Supplier is eligible &amp; unexpired)
                  </span>
                ) : (
                  <span className="font-bold text-rose-600 dark:text-rose-400">
                    FAILED ({resolved.failure_reason ?? 'Proof rejected'})
                  </span>
                )}
              </div>
              <ProofDetailsPanel
                title="Proof details"
                subtitle="Preview tx hash, contract address & challenge nonce"
              >
                <div>
                  <span className="text-muted-foreground block text-[11px]">Midnight Preview Transaction Hash:</span>
                  <span className="font-mono text-[11px] text-foreground break-all">
                    {resolved.preview_tx_hash ?? 'None (Level 2 simulated verification)'}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Midnight Contract Address:</span>
                  <span className="font-mono text-[11px] text-foreground break-all">
                    {resolved.contract_address ?? 'Not deployed / simulated fallback'}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Verification Timestamp (Backend Clock):</span>
                  <span className="font-mono text-foreground">
                    {new Date(resolved.verification_date).toUTCString()}
                  </span>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground text-[11px]">Single-Use Challenge Nonce:</span>
                    <button
                      type="button"
                      onClick={handleCopyNonce}
                      className="text-[10px] text-muted-foreground hover:text-foreground font-mono"
                    >
                      {copiedNonce ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <span className="font-mono text-[11px] text-foreground break-all block bg-muted/60 p-1.5 rounded mt-0.5">
                    {resolved.challenge_nonce}
                  </span>
                </div>
              </ProofDetailsPanel>
            </div>
          </div>

          {/* Private: What stays private */}
          <div className="rounded-lg border border-purple-500/20 bg-purple-500/5 p-4 space-y-3">
            <div className="flex items-center gap-2 border-b border-purple-500/20 pb-2">
              <span className="flex h-2 w-2 rounded-full bg-purple-500" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                Stays Private (Zero-Knowledge Witness)
              </h4>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="p-2 rounded bg-background/60 border border-purple-500/10">
                <span className="font-medium text-purple-700 dark:text-purple-300 block">
                  Credential Identifier
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Shielded in zero-knowledge circuit witness; never revealed to the buyer or verifier.
                </span>
              </div>

              <div className="p-2 rounded bg-background/60 border border-purple-500/10">
                <span className="font-medium text-purple-700 dark:text-purple-300 block">
                  Issue &amp; Expiry Dates
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Validated in-circuit (`credential.expiry &gt;= verification_date`); actual dates remain private.
                </span>
              </div>

              <div className="p-2 rounded bg-background/60 border border-purple-500/10">
                <span className="font-medium text-purple-700 dark:text-purple-300 block">
                  Subject Binding Proof
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Circuit asserts `credential.subject_id == supplier_id`. A credential for another supplier cannot be substituted.
                </span>
              </div>

              <div className="p-2 rounded bg-background/60 border border-purple-500/10">
                <span className="font-medium text-purple-700 dark:text-purple-300 block">
                  Registry Metadata &amp; Secrets
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Supplier commercial records, tax numbers, and private registry attributes remain hidden.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* What this proves and what it does not (Blueprint §6.6) */}
      <div className="p-3.5 rounded-lg border border-border bg-muted/30 text-xs space-y-1.5">
        <div className="font-semibold text-foreground flex items-center gap-1.5">
          <svg className="w-4 h-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Claim Boundary (Blueprint §6.6):
        </div>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground text-[11px]">
          <li>
            <strong>Proven:</strong> The supplier holds a credential issued by the allowlisted registry that is valid and unexpired as of the verification date.
          </li>
          <li>
            <strong>Not proven:</strong> Real-world financial solvency, product quality, or physical delivery. The issuer in this prototype is simulated.
          </li>
        </ul>
      </div>
    </div>
  );
}
