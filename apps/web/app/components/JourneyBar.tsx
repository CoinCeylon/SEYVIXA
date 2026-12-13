'use client';

import { usePathname } from 'next/navigation';
import { journeyForPath } from '../../lib/journey';
import StageIndicator from './StageIndicator';

/** Workflow stage indicator (Blueprint 4.3). Route-based: says which screen the owner is on, never that a step is done.
 *  The "Next" link now lives in the top bar (AppShell), following the Stitch layout. */
export default function JourneyBar() {
  const info = journeyForPath(usePathname());
  return (
    <StageIndicator
      currentStage={info ? info.stage : 'Request'}
      nextHref={info?.nextHref ?? undefined}
      nextLabel={info?.nextLabel ?? undefined}
    />
  );
}
