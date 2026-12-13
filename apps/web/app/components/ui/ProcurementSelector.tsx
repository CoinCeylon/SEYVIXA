'use client';

import React, { useEffect, useId, useState } from 'react';
import { DEFAULT_PROCUREMENT_ID } from '../../../lib/procurement-context';

export interface OwnerProcurementSummary {
  id: string;
  description: string;
  budget_lkr: string;
  status: string;
  receipt_id: string | null;
  has_receipt: boolean;
}

export default function ProcurementSelector({
  procurementId,
  onSelect,
  onClear,
  onRefresh,
  loading = false,
}: {
  procurementId: string;
  onSelect: (id: string) => void;
  onClear: () => void;
  onRefresh: () => void;
  loading?: boolean;
}) {
  const inputId = useId();
  const selectId = useId();
  const [draft, setDraft] = useState(procurementId);
  const [items, setItems] = useState<OwnerProcurementSummary[]>([]);
  const [showManualId, setShowManualId] = useState(false);

  useEffect(() => {
    setDraft(procurementId);
  }, [procurementId]);

  useEffect(() => {
    let active = true;
    fetch('/api/procurements', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { procurements?: OwnerProcurementSummary[] } | null) => {
        if (!active || !Array.isArray(data?.procurements)) return;
        setItems(data.procurements);
      })
      .catch(() => {
        // Keep manual ID entry working if list endpoint is unavailable
      });
    return () => {
      active = false;
    };
  }, [procurementId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSelect(draft.trim());
  };

  const receiptCount = items.filter((p) => p.has_receipt).length;

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Active procurement selector"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
    >
      {items.length > 0 && (
        <>
          <label htmlFor={selectId} className="text-[11px] font-medium text-muted-foreground">
            Active Procurement:
          </label>
          <select
            id={selectId}
            aria-label="Select procurement"
            value={items.some((p) => p.id === procurementId) ? procurementId : ''}
            onChange={(e) => {
              if (e.target.value) onSelect(e.target.value);
            }}
            className="min-h-8 max-w-[340px] rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground"
          >
            {!items.some((p) => p.id === procurementId) && (
              <option value="">Select a procurement…</option>
            )}
            {items.map((p) => {
              const shortDesc = p.description.length > 42 ? `${p.description.slice(0, 42)}…` : p.description;
              return (
                <option key={p.id} value={p.id}>
                  {p.has_receipt ? '[Receipt Ready] ' : ''}
                  {shortDesc}
                </option>
              );
            })}
          </select>
        </>
      )}
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading || !procurementId}
        className="min-h-8 rounded border border-border bg-card px-2.5 py-1 font-medium text-foreground hover:bg-muted disabled:opacity-50"
      >
        Refresh
      </button>
      {items.length > 0 && (
        <button
          type="button"
          onClick={() => setShowManualId((prev) => !prev)}
          className="min-h-8 rounded border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          {showManualId ? 'Hide ID' : 'Enter ID'}
        </button>
      )}
      {(showManualId || items.length === 0) && (
        <>
          <label htmlFor={inputId} className="font-mono text-[11px] font-medium text-muted-foreground">
            Active Procurement ID:
          </label>
          <input
            id={inputId}
            name="procurement_id"
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={DEFAULT_PROCUREMENT_ID}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="min-h-8 w-full min-w-0 sm:w-56 rounded border border-border bg-background px-2.5 py-1 font-mono text-[11px] text-foreground"
          />
          <button
            type="submit"
            className="min-h-8 rounded bg-brand px-3 py-1 font-semibold text-brand-on hover:bg-brand-hover"
          >
            Load
          </button>
          {procurementId && (
            <button
              type="button"
              onClick={onClear}
              className="min-h-8 rounded border border-border bg-card px-2.5 py-1 text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          )}
        </>
      )}
      <span className="ml-auto text-[11px] text-muted-foreground">
        {items.length > 0
          ? `${items.length} procurement${items.length === 1 ? '' : 's'} · ${receiptCount} with signed receipt${receiptCount === 1 ? '' : 's'}`
          : 'Scoped to active procurement'}
      </span>
    </form>
  );
}
