// Phase 2 — Restructured 5-group Navigation & Extensible Client-Side Permission Map (UX-only)
// Security note: Server-side session & Policy Gateway enforcement remains the sole authority.
// Today SEYVIXA has one effective authenticated role ('owner'). The permission map is structured
// for forward extensibility without exposing any fake role-switching UI.

export type EffectiveRole = 'owner';

export type NavGroupId =
  | 'main_workspace'
  | 'ai_intelligence'
  | 'trust_security'
  | 'blockchain_settlement'
  | 'management';

export interface NavItemConfig {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly group: NavGroupId;
  readonly allowedRoles: readonly EffectiveRole[];
  readonly description?: string;
}

export interface NavGroupConfig {
  readonly id: NavGroupId;
  readonly label: string;
  readonly items: readonly NavItemConfig[];
}

export const NAV_GROUPS: readonly NavGroupConfig[] = [
  {
    id: 'main_workspace',
    label: 'MAIN WORKSPACE',
    items: [
      { id: 'overview', label: 'Overview', href: '/overview', group: 'main_workspace', allowedRoles: ['owner'] },
      { id: 'workspace', label: 'Procurement Workspace', href: '/workspace', group: 'main_workspace', allowedRoles: ['owner'] },
      { id: 'suppliers', label: 'Suppliers', href: '/suppliers', group: 'main_workspace', allowedRoles: ['owner'] },
      { id: 'quotations', label: 'Quotations', href: '/quotations', group: 'main_workspace', allowedRoles: ['owner'] },
      { id: 'approvals', label: 'Approvals', href: '/approvals', group: 'main_workspace', allowedRoles: ['owner'] },
      { id: 'transactions', label: 'Transactions', href: '/transactions', group: 'main_workspace', allowedRoles: ['owner'] },
    ],
  },
  {
    id: 'ai_intelligence',
    label: 'AI INTELLIGENCE',
    items: [
      { id: 'ai-overview', label: 'AI Overview', href: '/ai', group: 'ai_intelligence', allowedRoles: ['owner'] },
      { id: 'trustrag', label: 'TrustRAG', href: '/ai/trustrag', group: 'ai_intelligence', allowedRoles: ['owner'] },
      { id: 'intentguard', label: 'IntentGuard AI', href: '/ai/intentguard', group: 'ai_intelligence', allowedRoles: ['owner'] },
      { id: 'trustarena', label: 'TrustArena', href: '/ai/trustarena', group: 'ai_intelligence', allowedRoles: ['owner'] },
      { id: 'sourcex', label: 'SourceX AI', href: '/ai/sourcex', group: 'ai_intelligence', allowedRoles: ['owner'] },
      { id: 'actiontwin', label: 'ActionTwin AI', href: '/ai/actiontwin', group: 'ai_intelligence', allowedRoles: ['owner'] },
      { id: 'quoteshield', label: 'QuoteShield AI', href: '/ai/quoteshield', group: 'ai_intelligence', allowedRoles: ['owner'] },
    ],
  },
  {
    id: 'trust_security',
    label: 'TRUST & SECURITY',
    items: [
      { id: 'trust-center', label: 'Trust Center', href: '/trust', group: 'trust_security', allowedRoles: ['owner'] },
      { id: 'policy-gateway', label: 'Policy Gateway', href: '/security/gateway', group: 'trust_security', allowedRoles: ['owner'] },
      { id: 'agent-permissions', label: 'Agent Permissions', href: '/security/permissions', group: 'trust_security', allowedRoles: ['owner'] },
      { id: 'security-events', label: 'Security Events', href: '/security/events', group: 'trust_security', allowedRoles: ['owner'] },
      { id: 'audit-trail', label: 'Audit Trail', href: '/security/audit', group: 'trust_security', allowedRoles: ['owner'] },
    ],
  },
  {
    id: 'blockchain_settlement',
    label: 'BLOCKCHAIN & SETTLEMENT',
    items: [
      { id: 'cardano-escrow', label: 'Cardano Escrow', href: '/blockchain/cardano', group: 'blockchain_settlement', allowedRoles: ['owner'] },
      { id: 'midnight-verify', label: 'Midnight Verification', href: '/blockchain/midnight', group: 'blockchain_settlement', allowedRoles: ['owner'] },
      { id: 'settlement-history', label: 'Settlement History', href: '/settlement', group: 'blockchain_settlement', allowedRoles: ['owner'] },
      { id: 'digital-receipts', label: 'Digital Receipts', href: '/blockchain/receipts', group: 'blockchain_settlement', allowedRoles: ['owner'] },
    ],
  },
  {
    id: 'management',
    label: 'MANAGEMENT',
    items: [
      { id: 'reports', label: 'Reports & Analytics', href: '/management/reports', group: 'management', allowedRoles: ['owner'] },
      { id: 'integrations', label: 'Integrations', href: '/management/integrations', group: 'management', allowedRoles: ['owner'] },
      { id: 'settings', label: 'Settings', href: '/management/settings', group: 'management', allowedRoles: ['owner'] },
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
