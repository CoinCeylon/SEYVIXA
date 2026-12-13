'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { journeyForPath } from '../../lib/journey';
import {
  findNavItemForPath,
  getVisibleNavGroups,
  type NavGroupId,
} from '../../lib/navigation';
import { connectWallet, getAddress, WalletError } from '../../lib/wallet';
import { getLandingUrl } from '../../lib/landing';
import JourneyBar from './JourneyBar';
import PersistentLabels from './PersistentLabels';

const SIDEBAR_GROUPS_KEY = 'seyvixa-sidebar-groups-v2';
const SIDEBAR_COLLAPSED_KEY = 'seyvixa-sidebar-collapsed';
const GUIDED_DEMO_KEY = 'seyvixa-guided-demo';

const GUIDED_DEMO_STEPS = [
  { num: 1, label: 'Quotes', href: '/quotations' },
  { num: 2, label: 'Supplier check', href: '/blockchain/midnight' },
  { num: 3, label: 'Approve', href: '/approvals' },
  { num: 4, label: 'Escrow', href: '/settlement' },
  { num: 5, label: 'Receipt', href: '/blockchain/receipts' },
] as const;

function truncateAddress(address: string): string {
  if (address.length <= 16) return address;
  return `${address.slice(0, 10)}...${address.slice(-4)}`;
}

function GroupIcon({ groupId, itemId }: { groupId: NavGroupId; itemId?: string }) {
  if (itemId === 'overview') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }
  if (itemId === 'quotations') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6M8 13h8M8 17h5" strokeLinecap="round" />
      </svg>
    );
  }
  if (itemId === 'approvals') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (itemId === 'settlement-history') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <rect x="3" y="11" width="18" height="11" rx="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      </svg>
    );
  }
  if (itemId === 'digital-receipts') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M4 2v20l3-2 2 2 3-2 3 2 2-2 3 2V2l-3 2-2-2-3 2-3-2-2 2-3-2Z" />
        <path d="M8 9h8M8 13h6" strokeLinecap="round" />
      </svg>
    );
  }
  if (itemId === 'suppliers') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" strokeLinecap="round" />
      </svg>
    );
  }
  if (groupId === 'advanced_evidence') {
    return (
      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <path d="M12 3v3m0 12v3M3 12h3m12 0h3" strokeLinecap="round" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      <rect width="20" height="14" x="2" y="6" rx="2" />
    </svg>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const journey = journeyForPath(pathname);
  const matchedNav = findNavItemForPath(pathname);
  const visibleGroups = getVisibleNavGroups('owner');

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<NavGroupId, boolean>>({
    primary_workflow: true,
    advanced_evidence: false,
  });

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [guidedDemo, setGuidedDemo] = useState<boolean>(false);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<{
    name: string;
    email: string | null;
    role: string;
  } | null>(null);
  const [authStatus, setAuthStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      try {
        const { getApps, getApp } = await import('firebase/app');
        if (getApps().length > 0) {
          const { getAuth, signOut } = await import('firebase/auth');
          await signOut(getAuth(getApp()));
        }
      } catch {
        // Ignore if Firebase client is not initialized in this tab
      }
    } finally {
      setSessionUser(null);
      setAccountMenuOpen(false);
      setSigningOut(false);
      window.location.assign('/login');
    }
  };

  useEffect(() => {
    if (pathname === '/login' || pathname.startsWith('/login/')) return;
    let active = true;
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean; name?: string; email?: string | null; role?: string } | null) => {
        if (!active) return;
        if (data?.authenticated && typeof data.name === 'string' && data.name.trim()) {
          setSessionUser({
            name: data.name.trim(),
            email: typeof data.email === 'string' ? data.email : null,
            role: typeof data.role === 'string' ? data.role : 'owner',
          });
          setAuthStatus('authenticated');
        } else {
          setSessionUser(null);
          setAuthStatus('unauthenticated');
          const nextPath = pathname && pathname.startsWith('/') ? pathname : '/workspace';
          window.location.replace(`/login?next=${encodeURIComponent(nextPath)}`);
        }
      })
      .catch(() => {
        if (!active) return;
        setSessionUser(null);
        setAuthStatus('unauthenticated');
        const nextPath = pathname && pathname.startsWith('/') ? pathname : '/workspace';
        window.location.replace(`/login?next=${encodeURIComponent(nextPath)}`);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    try {
      const current = document.documentElement.dataset.theme;
      if (current === 'dark' || current === 'light') setTheme(current);
      const savedGroups = localStorage.getItem(SIDEBAR_GROUPS_KEY);
      if (savedGroups) {
        setOpenGroups((prev) => ({ ...prev, ...(JSON.parse(savedGroups) as Partial<Record<NavGroupId, boolean>>) }));
      }
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true') {
        setCollapsed(true);
      }
      if (localStorage.getItem(GUIDED_DEMO_KEY) === 'true') {
        setGuidedDemo(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Auth pages render full-screen without console sidebar/topbar chrome.
  if (pathname === '/login' || pathname.startsWith('/login/')) {
    return <>{children}</>;
  }

  // Enforce authentication before rendering any dashboard screen.
  if (authStatus !== 'authenticated') {
    return (
      <div className="min-h-screen bg-[#1E1E24] text-[#F4F4F8] flex flex-col items-center justify-center gap-3 px-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" aria-hidden="true" className="h-9 w-9 rounded-md" />
        <p className="text-xs font-medium text-[#A4A4B0]">
          {authStatus === 'unauthenticated' ? 'Redirecting to sign in…' : 'Verifying session…'}
        </p>
      </div>
    );
  }

  const toggleGroup = (id: NavGroupId) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleSidebarCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleTheme = () => {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('seyvixa-theme', next);
    } catch {
      // ignore
    }
  };

  const toggleGuidedDemo = () => {
    setGuidedDemo((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(GUIDED_DEMO_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleWalletConnect = async () => {
    setWalletConnecting(true);
    setWalletError(null);
    try {
      await connectWallet();
      const addr = await getAddress();
      setWalletAddress(addr);
    } catch (err: unknown) {
      if (err instanceof WalletError) {
        setWalletError(err.message);
      } else {
        setWalletError('No CIP-30 testnet wallet detected.');
      }
    } finally {
      setWalletConnecting(false);
    }
  };

  const sidebarContent = (isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col justify-between">
      {/* Brand Header (pinned at top) — navigates back to landing page */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-3">
        <a
          href={getLandingUrl()}
          className="flex items-center gap-2.5 min-w-0"
          title="SEYVIXA — Back to Home"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" aria-hidden="true" className="h-7 w-7 shrink-0 rounded-md" />
          {(!collapsed || isMobileDrawer) && (
            <span className="truncate text-sm font-bold tracking-tight text-foreground">
              SEYVIXA <span className="font-semibold text-brand-text">TrustOS</span>
            </span>
          )}
        </a>
        {isMobileDrawer ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation drawer"
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-7 w-7 items-center justify-center rounded border border-border text-xs text-muted-foreground hover:bg-muted hover:text-foreground lg:inline-flex"
          >
            {collapsed ? '»' : '«'}
          </button>
        )}
      </div>

      {/* Workflow-first 2-Group Collapsible Navigation (6 primary items + collapsed Advanced / Evidence) */}
      <nav aria-label="Main navigation" className="sidebar-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-3 p-2">
        {visibleGroups.map((group) => {
          const isOpen = openGroups[group.id] ?? group.defaultOpen;
          const groupListId = `nav-group-${group.id}${isMobileDrawer ? '-mobile' : ''}`;
          return (
            <div key={group.id} className="space-y-1">
              {(!collapsed || isMobileDrawer) ? (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                  aria-controls={groupListId}
                  aria-label={`${group.label} navigation group (${group.items.length} links)`}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <span className="flex items-center gap-1.5">
                    <span>{group.label}</span>
                    {group.id === 'advanced_evidence' && (
                      <span className="rounded bg-muted px-1.5 py-0.2 text-[9px] font-medium text-muted-foreground">
                        {group.items.length}
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                </button>
              ) : (
                <div className="my-1 border-t border-border" role="separator" />
              )}

              {(isOpen || (collapsed && !isMobileDrawer && group.id === 'primary_workflow')) && (
                <ul id={groupListId} className="space-y-0.5">
                  {group.items.map((item) => {
                    const active =
                      pathname === item.href ||
                      (item.href !== '/ai' && pathname.startsWith(`${item.href}/`));
                    return (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          title={item.subtitle ? `${item.label} (${item.subtitle})` : item.label}
                          aria-current={active ? 'page' : undefined}
                          className={`flex min-h-9 items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                            collapsed && !isMobileDrawer ? 'justify-center' : ''
                          } ${
                            active
                              ? 'bg-brand-tint text-brand-text font-semibold'
                              : guidedDemo && item.happyPath
                                ? 'border border-brand/35 bg-brand-tint/30 text-foreground hover:bg-brand-tint/60'
                                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          <GroupIcon groupId={group.id} itemId={item.id} />
                          {(!collapsed || isMobileDrawer) && (
                            <span className="min-w-0 flex-1 leading-tight">
                              <span className="block truncate">{item.label}</span>
                              {item.subtitle && (
                                <span className="block truncate text-[10px] font-normal text-muted-foreground">
                                  {item.subtitle}
                                </span>
                              )}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* Footer: Authenticated User Session */}
      <div className="relative shrink-0 border-t border-border p-2 space-y-1.5">
        {(!collapsed || isMobileDrawer) && (
          <div className="flex items-center justify-between rounded border border-border bg-muted px-2.5 py-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Role</span>
            <span className="font-mono text-[11px] font-semibold text-foreground">
              {sessionUser?.role ?? 'owner'}
            </span>
          </div>
        )}
        {(() => {
          const displayName = sessionUser?.name ?? null;
          const initials = displayName
            ? displayName
                .split(/[\s._-]+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase() ?? '')
                .join('') || displayName.slice(0, 2).toUpperCase()
            : 'SI';

          if (!displayName) {
            return (
              <Link
                href={`/login?next=${encodeURIComponent(pathname || '/ai')}`}
                title="Sign in"
                className="flex min-h-8 items-center justify-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-tint font-mono text-[10px] font-bold text-brand-text">
                  {initials}
                </span>
                {(!collapsed || isMobileDrawer) && <span className="truncate">Sign in</span>}
              </Link>
            );
          }

          return (
            <div className="relative">
              {accountMenuOpen && (
                <div
                  role="menu"
                  className="absolute bottom-full left-0 right-0 mb-1.5 rounded-md border border-border bg-card p-2 shadow-lg z-30 space-y-2"
                >
                  {(!collapsed || isMobileDrawer) && (
                    <div className="border-b border-border pb-1.5 px-1">
                      <p className="truncate text-xs font-semibold text-foreground">{displayName}</p>
                      {sessionUser?.email && (
                        <p className="truncate text-[11px] text-muted-foreground">{sessionUser.email}</p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={signingOut}
                    onClick={handleLogout}
                    className="flex w-full items-center justify-center gap-1.5 rounded border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/20 disabled:opacity-60 cursor-pointer transition-colors"
                  >
                    <span>{signingOut ? 'Signing out…' : 'Log out'}</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                title={`${displayName}${sessionUser?.email ? ` (${sessionUser.email})` : ''} — Account menu`}
                className="flex w-full min-h-8 items-center justify-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-tint font-mono text-[10px] font-bold text-brand-text">
                  {initials}
                </span>
                {(!collapsed || isMobileDrawer) && (
                  <span className="truncate flex-1 text-left">{displayName}</span>
                )}
              </button>
            </div>
          );
        })()}
      </div>
    </div>
  );

  return (
    <div className="app-shell-viewport flex overflow-hidden bg-background text-foreground">
      {/* Desktop Sidebar (fixed to viewport height, scrolls independently) */}
      <aside
        className={`hidden h-full shrink-0 overflow-hidden border-r border-border bg-card lg:flex lg:flex-col transition-[width] duration-150 ${
          collapsed ? 'w-16' : 'w-56'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className="fixed inset-0 z-50 flex lg:hidden bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="h-full w-72 max-w-[85vw] border-r border-border bg-card shadow-xl">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar (56px) */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-border bg-card px-3 sm:px-6">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded border border-border text-foreground hover:bg-muted lg:hidden"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
              </svg>
            </button>
            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
                {matchedNav?.group.label ?? 'SEYVIXA TRUSTOS'}
              </span>
              <span className="hidden text-muted-foreground sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-semibold text-foreground">
                {matchedNav?.item.label ?? journey?.screen ?? 'Overview'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Client-side Guided Demo Toggle (highlights happy path, zero extra endpoints) */}
            <button
              type="button"
              onClick={toggleGuidedDemo}
              aria-pressed={guidedDemo}
              title="Highlight the 5-step happy path for demos (client-side only)"
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                guidedDemo
                  ? 'border-brand bg-brand-tint text-brand-text font-semibold'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${guidedDemo ? 'bg-brand' : 'bg-muted-foreground'}`}
                aria-hidden="true"
              />
              <span className="hidden md:inline">Guided demo</span>
              <span className="md:hidden">Demo</span>
            </button>

            {/* Theme Toggle (Light / Dark) */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>

            {/* CIP-30 Wallet Button */}
            <button
              type="button"
              onClick={handleWalletConnect}
              disabled={walletConnecting}
              title={walletError ?? (walletAddress ? `Connected: ${walletAddress}` : 'Connect Cardano testnet wallet (CIP-30)')}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 sm:gap-2 rounded-md border border-border bg-card px-2.5 sm:px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${walletAddress ? 'bg-ok' : 'bg-muted-foreground'}`}
                aria-hidden="true"
              />
              <span>
                {walletConnecting
                  ? 'Connecting…'
                  : walletAddress
                    ? 'Connected'
                    : 'Connect wallet'}
              </span>
              {walletAddress && (
                <span className="hidden font-mono text-[11px] text-muted-foreground md:inline">
                  {truncateAddress(walletAddress)}
                </span>
              )}
            </button>

            {journey?.nextHref && journey.nextLabel ? (
              <Link
                href={journey.nextHref}
                className="hidden min-h-9 items-center rounded-md bg-brand px-3 text-xs font-semibold text-brand-on hover:bg-brand-hover sm:inline-flex"
              >
                {journey.nextLabel} →
              </Link>
            ) : null}
          </div>
        </header>

        {/* Persistent labels from Blueprint Section 4.3 */}
        <div className="shrink-0">
          <PersistentLabels />
        </div>

        {/* Optional client-side Guided Demo happy-path strip */}
        {guidedDemo && (
          <div
            role="region"
            aria-label="Guided demo happy path"
            className="shrink-0 border-b border-brand/30 bg-brand-tint/40 px-3 sm:px-6 py-2"
          >
            <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-brand-text mr-1">
                  Guided demo:
                </span>
                {GUIDED_DEMO_STEPS.map((step, idx) => {
                  const isCurrent = pathname === step.href || pathname.startsWith(`${step.href}/`);
                  return (
                    <span key={step.href} className="inline-flex items-center gap-1">
                      {idx > 0 && (
                        <span className="text-muted-foreground" aria-hidden="true">
                          →
                        </span>
                      )}
                      <Link
                        href={step.href}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                          isCurrent
                            ? 'border-brand bg-brand text-brand-on font-semibold'
                            : 'border-border bg-card text-foreground hover:border-brand/60'
                        }`}
                      >
                        {step.num}. {step.label}
                      </Link>
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={toggleGuidedDemo}
                className="text-[11px] font-medium text-muted-foreground hover:text-foreground underline"
              >
                Hide
              </button>
            </div>
          </div>
        )}

        {/* Preserved 3-screen workflow journey bar on /workspace, /trust, /settlement */}
        <div className="shrink-0">
          <JourneyBar />
        </div>

        {/* Scrollable main content area */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-[1280px]">{children}</div>
        </div>
      </div>
    </div>
  );
}
