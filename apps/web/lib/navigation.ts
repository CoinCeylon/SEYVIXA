// UX simplification (D87): Workflow-first 2-group Navigation & Extensible Client-Side Permission Map (UX-only)
// Security note: Server-side session & Policy Gateway enforcement remains the sole authority.
// Today SEYVIXA has one effective authenticated role ('owner'). Every existing route stays reachable.

export type EffectiveRole = 'owner';

export type NavGroupId = 'primary_workflow' | 'advanced_evidence';

export interface NavItemConfig {
  readonly id: string;
  readonly label: string;
  readonly subtitle?: string;
  readonly href: string;
  readonly group: NavGroupId;
  readonly allowedRoles: readonly EffectiveRole[];
  readonly description?: string;
  readonly happyPath?: boolean;
}

export interface NavGroupConfig {
  readonly id: NavGroupId;
  readonly label: string;
  readonly defaultOpen: boolean;
  readonly items: readonly NavItemConfig[];
}

export const NAV_GROUPS: readonly NavGroupConfig[] = [
  {
    id: 'primary_workflow',
    label: 'WORKFLOW',
    defaultOpen: true,
    items: [
      { id: 'overview', label: 'Overview', href: '/overview', group: 'primary_workflow', allowedRoles: ['owner'], happyPath: true },
      { id: 'quotations', label: 'Quotations', href: '/quotations', group: 'primary_workflow', allowedRoles: ['owner'], happyPath: true },
      { id: 'approvals', label: 'Approvals', href: '/approvals', group: 'primary_workflow', allowedRoles: ['owner'], happyPath: true },
      { id: 'settlement-history', label: 'Settlement', href: '/settlement', group: 'primary_workflow', allowedRoles: ['owner'], happyPath: true },
      { id: 'digital-receipts', label: 'Receipts', href: '/blockchain/receipts', group: 'primary_workflow', allowedRoles: ['owner'], happyPath: true },
      { id: 'suppliers', label: 'Suppliers', href: '/suppliers', group: 'primary_workflow', allowedRoles: ['owner'], happyPath: true },
    ],
  },
  {
    id: 'advanced_evidence',
    label: 'ADVANCED / EVIDENCE',
    defaultOpen: false,
    items: [
      { id: 'workspace', label: 'Procurement Workspace', href: '/workspace', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'midnight-verify', label: 'Supplier eligibility', subtitle: 'Midnight', href: '/blockchain/midnight', group: 'advanced_evidence', allowedRoles: ['owner'], happyPath: true },
      { id: 'cardano-escrow', label: 'Escrow details', subtitle: 'Cardano', href: '/blockchain/cardano', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'trust-center', label: 'Trust & Approval Centre', href: '/trust', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'transactions', label: 'Transactions', href: '/transactions', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'quoteshield', label: 'Fraud check', subtitle: 'QuoteShield AI', href: '/ai/quoteshield', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'intentguard', label: 'Request check', subtitle: 'IntentGuard AI', href: '/ai/intentguard', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'actiontwin', label: 'Dry-run preview', subtitle: 'ActionTwin AI', href: '/ai/actiontwin', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'sourcex', label: 'Supplier discovery', subtitle: 'SourceX AI', href: '/ai/sourcex', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'trustrag', label: 'Evidence lookup', subtitle: 'TrustRAG', href: '/ai/trustrag', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'trustarena', label: 'Security tests', subtitle: 'TrustArena', href: '/ai/trustarena', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'ai-overview', label: 'AI tools overview', subtitle: 'All 6 AI modules', href: '/ai', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'policy-gateway', label: 'Policy rules', subtitle: 'Policy Gateway', href: '/security/gateway', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'agent-permissions', label: 'Agent permissions', href: '/security/permissions', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'security-events', label: 'Security alerts', href: '/security/events', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'audit-trail', label: 'Audit log', href: '/security/audit', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'reports', label: 'Reports & Analytics', href: '/management/reports', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'integrations', label: 'Integrations', href: '/management/integrations', group: 'advanced_evidence', allowedRoles: ['owner'] },
      { id: 'settings', label: 'Settings', href: '/management/settings', group: 'advanced_evidence', allowedRoles: ['owner'] },
    ],
  },
] as const;

export function getVisibleNavGroups(role: EffectiveRole | null): NavGroupConfig[] {
  if (!role) return [];
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.allowedRoles.includes(role)),
  })).filter((group) => group.items.length > 0);
}

export function findNavItemForPath(pathname: string | null | undefined): {
  group: NavGroupConfig;
  item: NavItemConfig;
} | null {
  const clean = (pathname ?? '').split('?')[0].replace(/\/+$/, '') || '/';
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (clean === item.href || (item.href !== '/ai' && clean.startsWith(`${item.href}/`))) {
        return { group, item };
      }
    }
  }
  return null;
}

export function canAccessPath(pathname: string | null | undefined, role: EffectiveRole | null): boolean {
  const clean = (pathname ?? '').split('?')[0].replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/login' || clean === '/forbidden') return true;
  const match = findNavItemForPath(clean);
  if (!match) return true; // Let Next.js render 404 for unknown routes
  if (!role) return false;
  return match.item.allowedRoles.includes(role);
}
