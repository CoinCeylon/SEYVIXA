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

export type WorkspaceSection = 'overview' | 'quotes' | 'activity' | 'ai';
export type TrustSection = 'approval' | 'ai-checks' | 'governance' | 'benchmarks';
export type SettlementSection = 'escrow' | 'receipt' | 'eligibility';
export type ConsoleSectionId = WorkspaceSection | TrustSection | SettlementSection;

export interface SidebarSectionItem {
  id: ConsoleSectionId;
  basePath: '/workspace' | '/trust' | '/settlement';
  href: string;
  label: string;
  description: string;
  isDefault?: boolean;
}

export interface SidebarGroup {
  id: 'procurement' | 'trust' | 'settlement';
  title: string;
  basePath: '/workspace' | '/trust' | '/settlement';
  items: readonly SidebarSectionItem[];
}

export const SIDEBAR_GROUPS: readonly SidebarGroup[] = [
  {
    id: 'procurement',
    title: 'Procurement',
    basePath: '/workspace',
    items: [
      {
        id: 'overview',
        basePath: '/workspace',
        href: '/workspace',
        label: 'Overview',
        description: 'Key metrics, active purchase request, and quick actions.',
        isDefault: true,
      },
      {
        id: 'quotes',
        basePath: '/workspace',
        href: '/workspace?section=quotes',
        label: 'Supplier Quotes',
        description: 'Compare collected supplier offers, prices, delivery days, and QuoteShield status.',
      },
      {
        id: 'activity',
        basePath: '/workspace',
        href: '/workspace?section=activity',
        label: 'Agent Activity',
        description: 'Watch live gateway ALLOW and DENY decisions made for your agents.',
      },
      {
        id: 'ai',
        basePath: '/workspace',
        href: '/workspace?section=ai',
        label: 'AI Discovery & Intent',
        description: 'Review multilingual IntentGuard constraints, SourceX discovery, and TrustRAG.',
      },
    ],
  },
  {
    id: 'trust',
    title: 'Trust & Approval',
    basePath: '/trust',
    items: [
      {
        id: 'approval',
        basePath: '/trust',
        href: '/trust',
        label: 'Purchase Approval',
        description: 'Select a supplier quote, evaluate ESCROW_LOCK, and sign with your Cardano wallet.',
        isDefault: true,
      },
      {
        id: 'ai-checks',
        basePath: '/trust',
        href: '/trust?section=ai-checks',
        label: 'Pre-Check & Fraud AI',
        description: 'Run ActionTwin pre-execution simulation and inspect QuoteShield fraud checks.',
      },
      {
        id: 'governance',
        basePath: '/trust',
        href: '/trust?section=governance',
        label: 'Permissions & Budget',
        description: 'Inspect agent grants, simulated LKR budget reservations, and the decision log.',
      },
      {
        id: 'benchmarks',
        basePath: '/trust',
        href: '/trust?section=benchmarks',
        label: 'Security Benchmarks',
        description: 'Inspect TrustArena adversarial security test suites across all AI modules.',
      },
    ],
  },
  {
    id: 'settlement',
    title: 'Settlement & Proof',
    basePath: '/settlement',
    items: [
      {
        id: 'escrow',
        basePath: '/settlement',
        href: '/settlement',
        label: 'Cardano Escrow',
        description: 'Prepare, sign, and verify buyer-controlled prototype escrow on Cardano testnet.',
        isDefault: true,
      },
      {
        id: 'receipt',
        basePath: '/settlement',
        href: '/settlement?section=receipt',
        label: 'Signed Receipt & Audit',
        description: 'Verify cryptographic receipts and QuoteShield quotation authenticity evidence.',
      },
      {
        id: 'eligibility',
        basePath: '/settlement',
        href: '/settlement?section=eligibility',
        label: 'Supplier Eligibility',
        description: 'Review Midnight zero-knowledge supplier eligibility disclosures (simulated issuer).',
      },
    ],
  },
] as const;

/** Resolves the active sidebar sub-section for a given pathname and ?section query param. */
export function resolveSection(
  pathname: string | null | undefined,
  rawSection: string | null | undefined
): SidebarSectionItem | null {
  const path = (pathname ?? '').split('?')[0].replace(/\/+$/, '') || '/';
  const group = SIDEBAR_GROUPS.find((g) => g.basePath === path);
  if (!group) return null;
  if (rawSection) {
    const match = group.items.find((item) => item.id === rawSection);
    if (match) return match;
  }
  return group.items.find((item) => item.isDefault) ?? group.items[0] ?? null;
}
