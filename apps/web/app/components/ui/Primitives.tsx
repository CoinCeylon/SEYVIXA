'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import DataProvenanceBadge, { type ProvenanceState } from './DataProvenanceBadge';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_TEXT_CLASSES: Record<StatusTone, string> = {
  success: 'text-slate-700 dark:text-slate-200',
  warning: 'text-amber-800 dark:text-amber-300',
  danger: 'text-rose-700 dark:text-rose-400',
  info: 'text-slate-700 dark:text-slate-200',
  neutral: 'text-muted-foreground',
};

function StatusToneIcon({ tone }: { tone: StatusTone }) {
  if (tone === 'success') {
    return (
      <svg className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (tone === 'danger') {
    return (
      <svg className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }
  if (tone === 'warning') {
    return (
      <svg className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 5V8.5M8 11H8.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (tone === 'info') {
    return (
      <svg className="h-3.5 w-3.5 shrink-0 text-brand-text" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 7.5V11M8 5.2H8.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="h-3 w-3 shrink-0 text-slate-400" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function ModuleStatusPill({
  label,
  tone = 'neutral',
  className = '',
}: {
  label: string;
  tone?: StatusTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${TONE_TEXT_CLASSES[tone]} ${className}`}
    >
      <StatusToneIcon tone={tone} />
      <span>{label}</span>
    </span>
  );
}

export function MetricCard({
  label,
  value,
  sublabel,
  provenance,
  provenanceTimestamp,
  provenanceReason,
}: {
  label: string;
  value: string | number | null | undefined;
  sublabel?: string;
  provenance: ProvenanceState;
  provenanceTimestamp?: string | null;
  provenanceReason?: string | null;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <DataProvenanceBadge
          state={provenance}
          timestamp={provenanceTimestamp}
          reason={provenanceReason}
        />
      </div>
      <p className="text-xl font-bold tracking-tight text-foreground tabular-nums">
        {value !== null && value !== undefined && String(value).length > 0 ? value : '—'}
      </p>
      {sublabel && <p className="text-xs text-muted-foreground">{sublabel}</p>}
    </div>
  );
}

/**
 * Escaped plain-text evidence viewer. Never renders raw HTML or active markdown from untrusted sources.
 */
export function EvidencePanel({
  title,
  sourceUrl,
  retrievedAt,
  contentHash,
  plainText,
  provenance,
  untrusted = true,
}: {
  title: string;
  sourceUrl?: string | null;
  retrievedAt?: string | null;
  contentHash?: string | null;
  plainText: string;
  provenance: ProvenanceState;
  untrusted?: boolean;
}) {
  const safeUrl = sourceUrl && sourceUrl.startsWith('https://') ? sourceUrl : null;
  return (
    <section className="rounded-lg border border-border bg-card p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-foreground">{title}</h3>
          {untrusted && (
            <span className="rounded border border-amber-600/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:text-amber-300">
              UNTRUSTED CONTENT (ESCAPED TEXT)
            </span>
          )}
        </div>
        <DataProvenanceBadge state={provenance} timestamp={retrievedAt} />
      </div>

      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-muted p-3 font-mono text-[11px] text-foreground">
        {plainText}
      </pre>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        {safeUrl ? (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-brand-text underline break-all"
          >
            {safeUrl}
          </a>
        ) : (
          <span>No verified HTTPS source URL</span>
        )}
        <div className="flex flex-wrap items-center gap-3 font-mono">
          {contentHash && <span>SHA-256: {contentHash.slice(0, 14)}…</span>}
          {retrievedAt && <span>{retrievedAt}</span>}
        </div>
      </div>
    </section>
  );
}

export interface TimelineEntry {
  id: string;
  title: string;
  timestamp: string;
  detail?: string;
  tone?: StatusTone;
  badge?: React.ReactNode;
}

export function Timeline({ items, emptyMessage = 'No events recorded yet.' }: { items: TimelineEntry[]; emptyMessage?: string }) {
  if (items.length === 0) {
    return <p className="text-xs text-muted-foreground py-3">{emptyMessage}</p>;
  }
  return (
    <ol className="relative space-y-3 border-l border-border pl-4">
      {items.map((item) => (
        <li key={item.id} className="relative space-y-1">
          <span
            className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-brand"
            aria-hidden="true"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">{item.title}</span>
            <div className="flex items-center gap-2">
              {item.badge}
              <time className="font-mono text-[11px] text-muted-foreground">{item.timestamp}</time>
            </div>
          </div>
          {item.detail && <p className="text-xs text-muted-foreground break-words">{item.detail}</p>}
        </li>
      ))}
    </ol>
  );
}

export function DetailDrawer({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail drawer"
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-card text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

/** Accessible confirmation dialog for state-changing actions (reconcile, verify, quote submit). */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open && typeof el.showModal === 'function') {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="fixed inset-0 z-50 m-auto w-full max-w-md rounded-xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50"
    >
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-md border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover disabled:opacity-50"
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mx-auto max-w-md text-xs text-muted-foreground">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load module data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="rounded-xl border border-rose-600/35 bg-rose-500/10 p-5 text-xs text-rose-900 dark:text-rose-200 space-y-2">
      <p className="font-semibold text-sm">{title}</p>
      <p>{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 rounded border border-rose-600/40 bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function SkeletonLoader({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-4 animate-pulse">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 rounded-lg border border-border bg-card" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-20 rounded-lg border border-border bg-card" />
      ))}
    </div>
  );
}

export function NoProcurementState({
  onSelectDefault,
}: {
  onSelectDefault?: () => void;
}) {
  return (
    <EmptyState
      title="No active procurement selected"
      description="SEYVIXA scopes AI analysis, quotations, simulations, and blockchain settlement to a specific owner procurement. Enter or load a procurement ID, or create one in the Procurement Workspace."
      action={
        <div className="flex flex-wrap justify-center gap-2">
          {onSelectDefault && (
            <button
              type="button"
              onClick={onSelectDefault}
              className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover"
            >
              Load Default Demo Procurement
            </button>
          )}
          <Link
            href="/workspace"
            className="rounded-md border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            Open Procurement Workspace
          </Link>
        </div>
      }
    />
  );
}

/**
 * Progressive disclosure wrapper for technical proof data (hashes, tx IDs, nonces, raw policy JSON).
 * Keeps verdicts and primary actions visible above the fold while preserving full verifiable evidence.
 */
export function ProofDetailsPanel({
  title = 'Proof details',
  subtitle = 'Hashes, transaction IDs & technical parameters',
  defaultOpen = false,
  children,
}: {
  title?: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details
      open={defaultOpen || undefined}
      className="group rounded-lg border border-border bg-muted/20"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 text-xs font-semibold text-foreground select-none hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-lg">
        <span className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-semibold text-foreground">{title}</span>
          {subtitle && (
            <span className="font-normal text-[11px] text-muted-foreground">
              {subtitle}
            </span>
          )}
        </span>
        <span
          aria-hidden="true"
          className="shrink-0 font-mono text-[11px] text-muted-foreground transition-transform group-open:rotate-90"
        >
          ▸
        </span>
      </summary>
      <div className="border-t border-border px-3.5 py-3 space-y-3">
        <p className="text-[11px] text-muted-foreground">
          Technical references only — a hash or transaction ID alone is never proof without signature and ledger verification.
        </p>
        {children}
      </div>
    </details>
  );
}

/** Shared honest "Not connected" destination for nav items with no backend endpoint yet. */
export function NotConnectedPage({
  title,
  section,
  description,
  relatedHref,
  relatedLabel,
}: {
  title: string;
  section: string;
  description: string;
  relatedHref?: string;
  relatedLabel?: string;
}) {
  return (
    <main className="p-6">
      <div className="mx-auto max-w-[1200px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{section}</p>
            <h1 className="text-2xl font-bold text-foreground">{title}</h1>
          </div>
          <DataProvenanceBadge state="UNAVAILABLE" reason="No backend endpoint connected" />
        </div>
        <EmptyState
          title={`${title} is not connected to a dedicated backend endpoint yet`}
          description={description}
          action={
            relatedHref && relatedLabel ? (
              <Link
                href={relatedHref}
                className="inline-flex rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover"
              >
                {relatedLabel}
              </Link>
            ) : undefined
          }
        />
      </div>
    </main>
  );
}
