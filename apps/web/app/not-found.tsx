import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="p-6">
      <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-8 text-center space-y-4">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-brand-text">404 — Not Found</p>
        <h1 className="text-2xl font-bold text-foreground">Page not found</h1>
        <p className="text-sm text-muted-foreground">
          The route you requested does not exist in SEYVIXA TrustOS.
        </p>
        <div className="flex justify-center gap-2 pt-2">
          <Link
            href="/ai"
            className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover"
          >
            Open AI Intelligence
          </Link>
          <Link
            href="/workspace"
            className="rounded-md border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            Procurement Workspace
          </Link>
        </div>
      </div>
    </main>
  );
}
