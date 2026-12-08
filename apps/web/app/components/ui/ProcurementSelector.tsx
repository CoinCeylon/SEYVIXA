'use client';

import React, { useId, useState } from 'react';
import { DEFAULT_PROCUREMENT_ID } from '../../../lib/procurement-context';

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
  const [draft, setDraft] = useState(procurementId);

  React.useEffect(() => {
    setDraft(procurementId);
  }, [procurementId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSelect(draft.trim());
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Active procurement selector"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
    >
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
        className="min-h-8 w-full min-w-0 sm:w-72 rounded border border-border bg-background px-2.5 py-1 font-mono text-[11px] text-foreground"
      />
      <button
        type="submit"
        className="min-h-8 rounded bg-brand px-3 py-1 font-semibold text-brand-on hover:bg-brand-hover"
      >
        Load
      </button>
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading || !procurementId}
        className="min-h-8 rounded border border-border bg-card px-2.5 py-1 font-medium text-foreground hover:bg-muted disabled:opacity-50"
      >
        Refresh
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
      <span className="ml-auto text-[11px] text-muted-foreground">
        Scoped to active procurement (no list endpoint in API)
      </span>
    </form>
  );
}
