'use client';

import React from 'react';
import {
  QUOTE_SHIELD_EVIDENCE_LABEL,
  type QuoteShieldStatus,
  type QuoteShieldVerificationResult,
} from '@seyvixa/shared';
import { ProofDetailsPanel } from './ui/Primitives';

export interface QuoteShieldPanelProps {
  /** Server-provided `detail.quote_authenticity` array (never fabricated). */
  readonly authenticity?: ReadonlyArray<QuoteShieldVerificationResult> | null;
  /** Number of quotes currently attached to the procurement. */
  readonly quotesCount?: number;
  /** Active quote ID on Screen 2 (optional; when omitted in evidence mode all quotes are listed). */
  readonly selectedQuoteId?: string;
  /** Whether the parent screen is showing live gateway data or offline mock fixtures. */
  readonly source: 'api' | 'mock';
  /** Screen 2 uses `selected` (focused on active quote); Screen 3 uses `evidence` (separate from receipt.v0). */
  readonly mode?: 'selected' | 'evidence';
}

export function quoteShieldBadgeMeta(
  record: QuoteShieldVerificationResult | null | undefined,
  source: 'api' | 'mock',
): {
  readonly label: string;
  readonly className: string;
  readonly detail: string;
} {
  if (!record) {
    if (source === 'mock') {
      return {
        label: 'Mock (Unverified)',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
        detail: 'Gateway offline — mock fixture has no server Ed25519 verification.',
      };
    }
    return {
      label: 'Unavailable',
      className: 'bg-slate-100 text-slate-700 border-slate-300',
      detail: 'No QuoteShield record returned by gateway.',
    };
  }

  switch (record.status as QuoteShieldStatus) {
    case 'VERIFIED':
      return {
        label: 'VERIFIED Ed25519',
        className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        detail: `Rev #${record.revision_number} · Key ${record.signing_key_id ?? 'enrolled'}`,
      };
    case 'UNSIGNED':
      return {
        label: 'UNSIGNED',
        className: 'bg-amber-100 text-amber-900 border-amber-300',
        detail: `Rev #${record.revision_number} · Legacy unsigned quote`,
      };
    case 'REVOKED_KEY':
      return {
        label: 'REVOKED_KEY',
        className: 'bg-red-100 text-red-900 border-red-300',
        detail: 'Supplier signing key has been revoked',
      };
    case 'EXPIRED':
      return {
        label: 'EXPIRED',
        className: 'bg-red-100 text-red-900 border-red-300',
        detail: 'Quotation validity window expired',
      };
    default:
      return {
        label: 'FAILED',
        className: 'bg-red-100 text-red-900 border-red-300',
        detail: record.reason_codes.join(', ') || 'Verification failed',
      };
  }
}

function riskBadgeClass(risk: QuoteShieldVerificationResult['risk_level']): string {
  switch (risk) {
    case 'LOW':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'MEDIUM':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'HIGH':
      return 'bg-orange-100 text-orange-900 border-orange-300';
    default:
      return 'bg-red-100 text-red-900 border-red-300';
  }
}

function QuoteShieldRecordCard({ record }: { readonly record: QuoteShieldVerificationResult }) {
  const badge = quoteShieldBadgeMeta(record, 'api');
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.className}`}>
            {badge.label}
          </span>
          <span className={`inline-flex items-center px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${riskBadgeClass(record.risk_level)}`}>
            Risk: {record.risk_level}
          </span>
          <span className="font-mono text-[11px] text-slate-600">
            Quote {record.quote_id.slice(0, 8)}… · rev #{record.revision_number}
          </span>
        </div>
        <span className="text-[11px] text-slate-600">
          Verified at <code className="font-mono">{record.verified_at}</code>
        </span>
      </div>

      {record.status === 'UNSIGNED' && (
        <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          <strong>Legacy unsigned quotation:</strong> No Ed25519 supplier signature is attached. Unsigned quotes are accepted only when the supplier has no enrolled QuoteShield signing key.
        </p>
      )}

      {record.fraud_signals.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-1 text-red-900">
          <strong className="block">QuoteShield Fraud &amp; Integrity Alerts</strong>
          <ul className="list-disc pl-4 space-y-0.5">
            {record.fraud_signals.map((sig, idx) => (
              <li key={`${sig.code}-${idx}`}>
                <code className="font-mono font-semibold">{sig.code}</code> ({sig.severity}): {sig.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ProofDetailsPanel
        title="Proof details"
        subtitle="Canonical quote hash, signing key & check flags"
      >
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 font-mono text-[11px]">
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <dt className="text-slate-500">Canonical Quote Hash</dt>
            <dd className="mt-0.5 text-slate-900 break-all" title={record.quote_hash}>
              {record.quote_hash.slice(0, 16)}…
            </dd>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <dt className="text-slate-500">Supplier Signing Key</dt>
            <dd className="mt-0.5 text-slate-900 break-all">
              {record.signing_key_id ?? 'None (unsigned)'}
              {record.signing_key_status ? ` (${record.signing_key_status})` : ''}
            </dd>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <dt className="text-slate-500">Payee &amp; Arithmetic</dt>
            <dd className="mt-0.5 text-slate-900">
              Payee: {record.payee_bound ? 'BOUND' : 'UNBOUND'} · Math:{' '}
              {record.arithmetic_valid ? 'EXACT' : 'MISMATCH'}
            </dd>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <dt className="text-slate-500">Expiry &amp; Injection Guard</dt>
            <dd className="mt-0.5 text-slate-900">
              Validity: {record.within_validity ? 'VALID' : 'EXPIRED'} · Injection:{' '}
              {record.prompt_injection_detected ? 'DETECTED' : 'CLEAN'}
            </dd>
          </div>
        </dl>
      </ProofDetailsPanel>
    </div>
  );
}

export default function QuoteShieldPanel({
  authenticity,
  quotesCount = 0,
  selectedQuoteId,
  source,
  mode = 'selected',
}: QuoteShieldPanelProps) {
  const records = authenticity ?? [];
  const selectedRecord =
    selectedQuoteId && records.length > 0
      ? records.find((r) => r.quote_id === selectedQuoteId) ?? null
      : records[0] ?? null;

  const heading =
    mode === 'evidence'
      ? 'QuoteShield AI — Separate Quotation Authenticity Evidence'
      : 'QuoteShield AI — Quotation Authenticity & Fraud Protection';

  return (
    <section
      aria-label="QuoteShield AI Quotation Authenticity"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between border-b border-slate-200 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'evidence' ? (
              <h3 className="text-lg font-bold text-slate-900">{heading}</h3>
            ) : (
              <h2 className="text-lg font-bold text-slate-900">{heading}</h2>
            )}
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-indigo-200 bg-indigo-50 text-indigo-800">
              Ed25519 · Append-Only Revisions
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {QUOTE_SHIELD_EVIDENCE_LABEL}. Verifies supplier signing authority, payee-address binding, expiry, integer-cent math, and prompt-injection/price anomalies without modifying <code className="font-mono">receipt.v0</code>.
          </p>
        </div>
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium shrink-0 ${
            source === 'api'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {source === 'api' ? 'Gateway Server Evidence' : 'Mock Mode (Gateway Offline)'}
        </span>
      </div>

      {/* Honest State Resolution — never hides the panel, never fabricates VERIFIED in mock mode */}
      {source === 'mock' ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 space-y-1">
          <p className="font-semibold">Mock fixture mode — QuoteShield verification not executed</p>
          <p>
            The gateway API is currently offline, so local sample quotations do not carry live server-verified Ed25519 signatures or key-revocation checks. Connect to the live gateway to inspect authoritative QuoteShield evidence.
          </p>
        </div>
      ) : quotesCount === 0 && records.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
          <p className="font-semibold text-slate-900">No supplier quotations recorded yet</p>
          <p>
            Once quotations are submitted to this procurement, QuoteShield AI displays cryptographic signature status, revision number, canonical <code className="font-mono">quote_hash</code>, payee binding, and fraud alerts here.
          </p>
        </div>
      ) : mode === 'evidence' ? (
        records.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
            <p className="font-semibold text-slate-900">QuoteShield evidence unavailable</p>
            <p>
              The gateway response did not include <code className="font-mono">quote_authenticity</code> records for this procurement. Existing <code className="font-mono">receipt.v0</code> verification remains independent and unaffected.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {records.map((rec) => (
              <QuoteShieldRecordCard key={`${rec.quote_id}-${rec.revision_number}`} record={rec} />
            ))}
          </div>
        )
      ) : !selectedRecord ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
          <p className="font-semibold text-slate-900">QuoteShield evidence unavailable for selected quotation</p>
          <p>
            No server verification record matched the currently selected quotation. Refresh from the gateway or select another quotation.
          </p>
        </div>
      ) : (
        <QuoteShieldRecordCard record={selectedRecord} />
      )}
    </section>
  );
}
