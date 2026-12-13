'use client';

import React, { useEffect, useState } from 'react';
import GatewayNotice from '../../components/GatewayNotice';
import QuoteShieldPanel from '../../components/QuoteShieldPanel';
import SignInRequired from '../../components/SignInRequired';
import DataProvenanceBadge from '../../components/ui/DataProvenanceBadge';
import PageHeader from '../../components/ui/PageHeader';
import ProcurementSelector from '../../components/ui/ProcurementSelector';
import {
  ConfirmDialog,
  EmptyState,
  EvidencePanel,
  MetricCard,
  NoProcurementState,
  SkeletonLoader,
} from '../../components/ui/Primitives';
import {
  DEFAULT_PROCUREMENT_ID,
  useActiveProcurement,
} from '../../../lib/procurement-context';
import { deriveQuoteShieldVerdict } from '../../../lib/quoteshield-verdict';

export default function QuoteShieldModulePage() {
  const {
    procurementId,
    setProcurementId,
    clearProcurement,
    detail,
    source,
    loading,
    error,
    signedOut,
    refresh,
  } = useActiveProcurement();

  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');
  const [supplierId, setSupplierId] = useState('');
  const [amountLkr, setAmountLkr] = useState('');
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string; payee_address: string | null }>>([]);
  const [quoteNotes, setQuoteNotes] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (signedOut) return;
    let active = true;
    fetch('/api/suppliers', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { suppliers?: Array<{ id: string; name: string; payee_address: string | null }> } | null) => {
        if (!active || !Array.isArray(data?.suppliers)) return;
        setSuppliers(data.suppliers);
        if (!supplierId && data.suppliers[0]) {
          setSupplierId(data.suppliers[0].id);
        }
      })
      .catch(() => {
        // Keep manual UUID entry working if list is unavailable
      });
    return () => {
      active = false;
    };
  }, [signedOut, supplierId]);

  const authList = detail?.quote_authenticity ?? [];
  const quotes = detail?.quotes ?? [];
  const activeAuth =
    authList.find((a) => a.quote_id === selectedQuoteId) ?? authList[0] ?? null;
  const activeQuote =
    quotes.find((q) => q.id === (activeAuth?.quote_id ?? selectedQuoteId)) ?? quotes[0] ?? null;

  const provenanceState =
    source === 'api'
      ? authList.length > 0
        ? 'DETERMINISTIC FALLBACK'
        : 'UNAVAILABLE'
      : 'CACHED';

  const handleConfirmSubmit = async () => {
    if (!detail || source !== 'api') return;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    try {
      const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';
      const res = await fetch(`${base}/api/quotes`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          procurement_id: detail.procurement.id,
          supplier_id: supplierId.trim(),
          amount_lkr: amountLkr.trim(),
          quote_data: {
            item: detail.procurement.description,
            quantity: Number.parseInt(/\b(?:buy|order|need|procure)\s+(\d+)\b/i.exec(detail.procurement.description)?.[1] ?? '1', 10) || 1,
            delivery_days: 5,
            notes: quoteNotes.trim() || 'Submitted via QuoteShield inspector',
          },
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error ?? `HTTP ${res.status}`);
      }
      setSubmitMessage('Quotation submitted to gateway and queued for QuoteShield verification.');
      setSupplierId('');
      setAmountLkr('');
      setQuoteNotes('');
      setConfirmOpen(false);
      refresh();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit quotation.');
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <PageHeader
          title="Fraud check"
          productSubtitle="QuoteShield AI"
          subtitle="Verify supplier quotation signatures, catch price anomalies or prompt-injection attempts, and bind exact quote revisions before approval."
          breadcrumbs={[
            { label: 'Advanced / Evidence', href: '/ai' },
            { label: 'Fraud check' },
          ]}
          badge={
            <DataProvenanceBadge
              state={provenanceState}
              reason={authList.length === 0 ? 'No server authenticity records for this procurement' : null}
            />
          }
        />

        <ProcurementSelector
          procurementId={procurementId}
          onSelect={setProcurementId}
          onClear={clearProcurement}
          onRefresh={refresh}
          loading={loading}
        />

        {error && !signedOut && <GatewayNotice message={error} onRetry={refresh} />}

        {signedOut ? (
          <SignInRequired onRetry={refresh} />
        ) : !procurementId ? (
          <NoProcurementState onSelectDefault={() => setProcurementId(DEFAULT_PROCUREMENT_ID)} />
        ) : loading && !detail ? (
          <SkeletonLoader rows={3} />
        ) : detail ? (
          <>
            {/* 4-Verdict Summary Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(['Verified', 'Suspicious', 'Invalid', 'Unverified'] as const).map((v) => {
                const count = authList.filter((a) => deriveQuoteShieldVerdict(a).verdict === v).length;
                return (
                  <MetricCard
                    key={v}
                    label={`${v} Quotes`}
                    value={authList.length > 0 ? count : 0}
                    sublabel="Server-verified verdict"
                    provenance={provenanceState}
                  />
                );
              })}
            </div>

            {/* Verification Layout: Document Inspector (Left) + Verdict Rail (Right) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-4">
                {quotes.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {quotes.map((q) => {
                      const auth = authList.find((a) => a.quote_id === q.id);
                      const v = auth ? deriveQuoteShieldVerdict(auth) : null;
                      const isSelected = (activeQuote?.id ?? '') === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setSelectedQuoteId(q.id)}
                          className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                            isSelected
                              ? 'border-brand bg-brand-tint text-brand-text font-semibold'
                              : 'border-border bg-card text-foreground hover:bg-muted'
                          }`}
                        >
                          Quote {q.id.slice(0, 8)} · LKR {q.amount}
                          {v ? ` (${v.icon} ${v.verdict})` : ''}
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeQuote ? (
                  <EvidencePanel
                    title={`Quotation Document Payload — ${activeQuote.id.slice(0, 8)}…`}
                    retrievedAt={activeAuth?.verified_at}
                    contentHash={activeAuth?.quote_hash ?? null}
                    plainText={JSON.stringify(activeQuote.quote_data ?? {}, null, 2)}
                    provenance={provenanceState}
                    untrusted
                  />
                ) : (
                  <EmptyState
                    title="No quotations stored for this procurement"
                    description="Submit a supplier quotation below or via the Procurement Workspace to inspect its Ed25519 signature and fraud indicators."
                  />
                )}

                {/* Full QuoteShield Panel */}
                <QuoteShieldPanel
                  authenticity={detail.quote_authenticity}
                  quotesCount={detail.quotes.length}
                  source={source === 'api' ? 'api' : 'mock'}
                />
              </div>

              {/* Verdict Rail & Submit Quotation Form */}
              <aside className="lg:col-span-5 space-y-4">
                <section className="rounded-xl border border-border bg-card p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-foreground">Verdict Rail</h2>
                  {activeAuth ? (
                    (() => {
                      const v = deriveQuoteShieldVerdict(activeAuth);
                      return (
                        <div className="space-y-3 text-xs">
                          <div className={`rounded-lg border p-3.5 space-y-1 ${v.tone}`}>
                            <p className="font-mono text-sm font-bold">
                              {v.icon} {v.verdict}
                            </p>
                            <p>{v.explanation}</p>
                          </div>
                          <dl className="space-y-2">
                            <div className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">Server Status</dt>
                              <dd className="font-mono font-semibold text-foreground">{activeAuth.status}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">Revision</dt>
                              <dd className="font-mono text-foreground">#{activeAuth.revision_number}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">Payee Bound</dt>
                              <dd className="font-mono text-foreground">{activeAuth.payee_bound ? 'Yes' : 'No'}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">Fraud / Injection Signals</dt>
                              <dd className="font-mono text-foreground">{activeAuth.fraud_signals.length}</dd>
                            </div>
                          </dl>
                          {activeAuth.fraud_signals.length > 0 && (
                            <ul className="list-disc pl-4 text-rose-700 dark:text-rose-300 space-y-1">
                              {activeAuth.fraud_signals.map((sig, i) => (
                                <li key={`${sig.code}-${i}`}>{sig.code}: {sig.message}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Select a quotation to view its server-verified QuoteShield verdict.
                    </p>
                  )}
                </section>

                {/* Submit Quotation (Owner Session POST /api/quotes with ConfirmDialog) */}
                <section className="rounded-xl border border-border bg-card p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-foreground">Submit Quotation for Inspection</h2>
                  <p className="text-xs text-muted-foreground">
                    Submits a quotation to <code className="font-mono">POST /api/quotes</code> under your owner session. Unsigned quotes are labeled <strong>Unverified</strong> and blocked if the supplier has an enrolled Ed25519 key.
                  </p>
                  {submitMessage && (
                    <div role="status" className="rounded border border-emerald-600/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                      {submitMessage}
                    </div>
                  )}
                  {submitError && (
                    <div role="alert" className="rounded border border-rose-600/35 bg-rose-500/10 p-2.5 text-xs text-rose-800 dark:text-rose-300">
                      {submitError}
                    </div>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setConfirmOpen(true);
                    }}
                    className="space-y-3 text-xs"
                  >
                    <div>
                      <label htmlFor="qs-supplier-id" className="block font-medium text-foreground mb-1">
                        Supplier
                      </label>
                      {suppliers.length > 0 ? (
                        <select
                          id="qs-supplier-id"
                          name="supplier_id"
                          required
                          value={supplierId}
                          onChange={(e) => setSupplierId(e.target.value)}
                          className="w-full min-h-9 rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        >
                          {suppliers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                              {s.payee_address ? ' (Preprod Payee Ready)' : ' (No Payee Address)'} — {s.id.slice(0, 8)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="qs-supplier-id"
                          name="supplier_id"
                          type="text"
                          required
                          value={supplierId}
                          onChange={(e) => setSupplierId(e.target.value)}
                          placeholder="Supplier UUID"
                          className="w-full min-h-9 rounded border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
                        />
                      )}
                    </div>
                    <div>
                      <label htmlFor="qs-amount" className="block font-medium text-foreground mb-1">
                        Quoted Amount (Simulated LKR)
                      </label>
                      <input
                        id="qs-amount"
                        name="amount_lkr"
                        type="text"
                        required
                        value={amountLkr}
                        onChange={(e) => setAmountLkr(e.target.value)}
                        placeholder="70000.00"
                        className="w-full min-h-9 rounded border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="qs-notes" className="block font-medium text-foreground mb-1">
                        Quotation Details (escaped plain text)
                      </label>
                      <textarea
                        id="qs-notes"
                        name="notes"
                        rows={2}
                        value={quoteNotes}
                        onChange={(e) => setQuoteNotes(e.target.value)}
                        className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={source !== 'api' || submitting}
                      className="w-full min-h-9 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover disabled:opacity-50"
                    >
                      Submit Quotation to Gateway
                    </button>
                  </form>
                </section>
              </aside>
            </div>

            <ConfirmDialog
              open={confirmOpen}
              title="Confirm quotation submission"
              description={`Submit quotation for supplier ${supplierId} at simulated LKR ${amountLkr} to POST /api/quotes? This writes a new quotation record to PostgreSQL.`}
              confirmLabel="Submit Quotation"
              busy={submitting}
              onConfirm={handleConfirmSubmit}
              onCancel={() => setConfirmOpen(false)}
            />
          </>
        ) : null}
      </div>
    </main>
  );
}
