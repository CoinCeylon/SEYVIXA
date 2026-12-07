'use client';

import Link from 'next/link';

/** Shown instead of sample data when the gateway answers 401/403 (owner not signed in). Display only. */
export default function SignInRequired({ onRetry }: { onRetry: () => void }) {
  const next = typeof window !== 'undefined' ? window.location.pathname : '/workspace';
  return (
    <section
      role="alert"
      aria-label="Sign in required"
      className="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-lg border border-border bg-white p-8 text-center"
    >
      <h2 className="text-base font-semibold text-slate-900">Sign in as the owner to continue</h2>
      <p className="text-sm text-slate-500">
        This screen shows your procurement data, which needs an owner session. No sample data is shown while you are signed out.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Link
          href={`/login?next=${encodeURIComponent(next)}`}
          className="inline-flex min-h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
        >
          Sign in
        </Link>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
        >
          I have signed in — retry
        </button>
      </div>
    </section>
  );
}
