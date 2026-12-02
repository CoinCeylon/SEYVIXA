'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { journeyForPath } from '../../lib/journey';
import StageIndicator from './StageIndicator';

/** "You are here / Next" banner under the stage indicator (UI step 1, Blueprint Section 4.3). */
export default function JourneyBar() {
  const info = journeyForPath(usePathname());
  if (!info) return <StageIndicator currentStage="Request" />;
  return (
    <>
      <StageIndicator currentStage={info.stage} />
      <section aria-label="Where you are" className="border-b border-indigo-100 bg-indigo-50/60 px-6 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-800">
            <span className="font-semibold text-indigo-900">You are here: {info.screen}.</span>{' '}
            {info.here}{info.next ? ` ${info.next}` : ''}
          </p>
          {info.nextHref && info.nextLabel ? (
            <Link
              href={info.nextHref}
              className="inline-flex min-h-11 items-center rounded-md bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
            >
              {info.nextLabel} →
            </Link>
          ) : null}
        </div>
      </section>
    </>
  );
}
