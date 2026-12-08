'use client';

import React from 'react';
import Link from 'next/link';
import { describeGatewayError } from '../../lib/gateway-status';

/** Plain-language gateway problem banner with Retry and direct Sign in link (UI step 5). */
export default function GatewayNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  const text = describeGatewayError(message);
  const needsSignIn = /\b401\b|unauthenticated|signed out|sign in/i.test(message) || /sign in/i.test(text.title + ' ' + text.body);

  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="text-sm font-semibold text-amber-950">{text.title}</p>
        <p className="mt-1 text-sm text-amber-900">{text.body}</p>
        <details className="mt-2 text-xs text-amber-900">
          <summary className="cursor-pointer font-medium">Technical detail</summary>
          <p className="mt-1 break-words font-mono">{message}</p>
        </details>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {needsSignIn && (
          <Link
            href="/login"
            className="inline-flex min-h-10 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            Sign in
          </Link>
        )}
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-10 items-center justify-center rounded-md border border-amber-400 bg-white px-4 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
        >
          Retry
        </button>
      </div>
    </div>
  );
}
