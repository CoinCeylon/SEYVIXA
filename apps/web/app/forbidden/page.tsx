import Link from 'next/link';

export default function ForbiddenPage() {
  return (
    <main className="p-4 sm:p-6">
      <div className="mx-auto max-w-lg rounded-xl border border-rose-600/35 bg-card p-8 text-center space-y-4">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-bad">403 — Forbidden</p>
        <h1 className="text-2xl font-bold text-foreground">Access restricted</h1>
        <p className="text-sm text-muted-foreground">
          Your current session does not have permission to view this module. Sign in as an authorized owner session to continue.
        </p>
        <div className="flex justify-center gap-2 pt-2">
          <Link
            href="/login"
            className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-on hover:bg-brand-hover"
          >
            Owner Sign-In
          </Link>
          <Link
            href="/workspace"
            className="rounded-md border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            Return to Workspace
          </Link>
        </div>
      </div>
    </main>
  );
}
