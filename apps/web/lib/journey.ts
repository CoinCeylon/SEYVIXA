// UI step 1 (guidance bar). Pure helper: maps the current screen to the workflow stage and plain-language guidance.
// Route-based only: it says which screen the owner is on, never that an earlier step is complete.

export type JourneyStage = 'Request' | 'Quotes' | 'Eligibility' | 'Approval' | 'Escrow' | 'Receipt';

export interface JourneyInfo {
  stage: JourneyStage;
  screen: string;
  here: string;
  next: string | null;
  nextHref: string | null;
  nextLabel: string | null;
}

const WORKSPACE: JourneyInfo = {
  stage: 'Request',
  screen: 'Procurement Workspace',
  here: 'Create the purchase request, then compare the supplier quotes the agent collected.',
  next: 'Next: review the agent’s recommendation and approve it.',
  nextHref: '/trust',
  nextLabel: 'Go to Trust & Approval',
};

const TRUST: JourneyInfo = {
  stage: 'Approval',
  screen: 'Trust & Approval Centre',
  here: 'See what the agents are allowed to do and approve the purchase with your wallet signature.',
  next: 'Next: check the eligibility proof, hold funds in escrow and get the receipt.',
  nextHref: '/settlement',
  nextLabel: 'Go to Settlement & Proof',
};

const SETTLEMENT: JourneyInfo = {
  stage: 'Escrow',
  screen: 'Settlement & Proof Centre',
  here: 'Check supplier eligibility, hold test ADA in escrow, and verify the signed receipt.',
  next: null,
  nextHref: null,
  nextLabel: null,
};

/** Returns guidance for a pathname, or null when the path is not one of the three screens. */
export function journeyForPath(pathname: string | null | undefined): JourneyInfo | null {
  const path = (pathname ?? '').split('?')[0].replace(/\/+$/, '') || '/';
  if (path === '/workspace') return WORKSPACE;
  if (path === '/trust') return TRUST;
  if (path === '/settlement') return SETTLEMENT;
  return null;
}

export const NAV_ITEMS = [
  { href: '/workspace', label: 'Procurement Workspace' },
  { href: '/trust', label: 'Trust & Approval Centre' },
  { href: '/settlement', label: 'Settlement & Proof Centre' },
] as const;
