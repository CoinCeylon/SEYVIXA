'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useState, type ReactNode } from 'react';
import {
  SIDEBAR_GROUPS,
  journeyForPath,
  resolveSection,
  type ConsoleSectionId,
} from '../../lib/journey';
import { connectWallet, getAddress, WalletError } from '../../lib/wallet';
import PersistentLabels from './PersistentLabels';
import JourneyBar from './JourneyBar';

// F9 / Blueprint 4.3: one navigation, one session, three connected screens organized into focused
// sub-sections in the left sidebar (240px sidebar, 56px top bar). The owner identity is NOT hard-coded
// here: it comes only from the server-side session set via /login (POST /api/auth/login).

const SECTION_ICONS: Record<ConsoleSectionId, ReactNode> = {
  overview: (
    <>
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="14" rx="1" />
      <rect width="7" height="7" x="3" y="14" rx="1" />
    </>
  ),
  quotes: (
    <>
      <path d="M3 6h18" />
      <path d="M3 12h18" />
      <path d="M3 18h18" />
      <path d="M8 6v12" />
    </>
  ),
  activity: (
    <>
      <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
    </>
  ),
  ai: (
    <>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      <path d="M19 3v4" />
      <path d="M21 5h-4" />
    </>
  ),
  approval: (
    <>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  'ai-checks': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4l2.5 2.5" />
    </>
  ),
  governance: (
    <>
      <path d="M12 2v20" />
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
    </>
  ),
  benchmarks: (
    <>
      <path d="M3 3v18h18" />
      <path d="m19 9-5 5-4-4-3 3" />
    </>
  ),
  escrow: (
    <>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  receipt: (
    <>
      <path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="m3 15 2 2 4-4" />
    </>
  ),
  eligibility: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="m16 11 2 2 4-4" />
    </>
  ),
};

function SectionIcon({ id }: { id: ConsoleSectionId }) {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SECTION_ICONS[id]}
    </svg>
  );
}

function truncateAddress(address: string): string {
  if (address.length <= 16) return address;
  return `${address.slice(0, 10)}...${address.slice(-4)}`;
}

function AppShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const searchParams = useSearchParams();
  const info = journeyForPath(pathname);
  const activeSection = resolveSection(pathname, searchParams.get('section'));

  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  // Auth pages render full-screen without console sidebar/topbar chrome.
  if (pathname === '/login' || pathname.startsWith('/login/')) {
    return <>{children}</>;
  }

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

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Left Sidebar (248px on desktop, collapses to 64px icon rail on tablet/mobile) */}
      <aside className="flex h-full w-16 shrink-0 flex-col justify-between overflow-y-auto border-r border-border bg-white lg:w-[248px]">
        <div className="flex flex-col">
          {/* Brand Header */}
          <div className="flex h-14 items-center justify-center gap-3 border-b border-border px-4 lg:justify-start">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-accent" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M8 1.5L13.5 4.75V11.25L8 14.5L2.5 11.25V4.75L8 1.5Z"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M8 5.25V10.75M5.25 8H10.75"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <span className="hidden text-sm font-semibold tracking-tight text-slate-900 lg:inline">
              SEYVIXA <span className="font-medium text-accent-deep">TrustOS</span>
            </span>
          </div>

          {/* Categorized Navigation */}
          <nav aria-label="Main" className="flex flex-col gap-4 p-2 lg:p-3">
            {SIDEBAR_GROUPS.map((group) => {
              const isGroupRoute = pathname === group.basePath || pathname.startsWith(group.basePath + '/');
              return (
                <div key={group.id} className="flex flex-col gap-1">
                  <div className="hidden items-center justify-between px-2 pb-0.5 lg:flex">
                    <span
                      className={`font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                        isGroupRoute ? 'text-accent-deep' : 'text-slate-400'
                      }`}
                    >
                      {group.title}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {group.items.map((item) => {
                      const active = isGroupRoute && activeSection?.id === item.id;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          title={`${group.title} — ${item.label}`}
                          aria-current={active ? 'page' : undefined}
                          className={`flex min-h-9 items-center justify-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150 lg:justify-start ${
                            active
                              ? 'bg-accent-tint text-primary shadow-[inset_2px_0_0_0_var(--color-accent,#4f46e5)]'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <SectionIcon id={item.id} />
                          <span className="hidden truncate lg:inline">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Bottom Tenant & Owner Session Card (Stitch sidebar footer) */}
        <div className="flex flex-col gap-3 border-t border-border p-2 lg:p-3">
          <div className="hidden items-center justify-between rounded border border-border bg-slate-50 px-2 py-1 lg:flex">
            <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-500">Tenant</span>
            <span className="text-[13px] font-medium text-slate-900">Demo SME</span>
          </div>

          <Link
            href={`/login?next=${encodeURIComponent(pathname || '/workspace')}`}
            title="Owner sign-in"
            className="flex items-center justify-center gap-2 rounded border border-border bg-white px-2 py-2 text-[13px] font-medium text-slate-900 transition-colors duration-150 hover:border-light-border-hover hover:bg-slate-50 lg:justify-between"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-tint font-mono text-[11px] font-medium text-accent-deep"
                aria-hidden="true"
              >
                OW
              </div>
              <div className="hidden min-w-0 flex-col lg:flex">
                <span className="truncate text-[13px] font-medium text-slate-900">Owner session</span>
                <span className="truncate font-mono text-[11px] text-slate-500">Switch / sign in</span>
              </div>
            </div>
            <svg
              className="hidden h-4 w-4 shrink-0 text-slate-500 lg:block"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              <polyline points="10 17 15 12 10 7" />
              <line x1="15" x2="3" y1="12" y2="12" />
            </svg>
          </Link>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar (56px) */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-white px-6">
          <div className="flex items-center gap-2 text-[13px] min-w-0">
            <span className="truncate text-slate-500">{info?.screen ?? 'SEYVIXA TrustOS'}</span>
            <span className="text-slate-400" aria-hidden="true">/</span>
            <span className="truncate font-medium text-slate-900">
              {activeSection?.label ?? 'Overview'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleWalletConnect}
              disabled={walletConnecting}
              title={walletError ?? (walletAddress ? `Connected: ${walletAddress}` : 'Connect Cardano testnet wallet (CIP-30)')}
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded border border-border bg-white px-3 text-[13px] font-medium text-slate-900 transition-colors duration-150 hover:border-light-border-hover hover:bg-slate-50 disabled:opacity-60"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${walletAddress ? 'bg-ok' : 'bg-slate-400'}`}
                aria-hidden="true"
              />
              <span>
                {walletConnecting
                  ? 'Connecting…'
                  : walletAddress
                  ? 'Wallet connected'
                  : 'Connect wallet'}
              </span>
              {walletAddress && (
                <span className="hidden font-mono text-xs text-slate-500 sm:inline">
                  {truncateAddress(walletAddress)}
                </span>
              )}
            </button>

            {info?.nextHref && info.nextLabel ? (
              <Link
                href={info.nextHref}
                className="hidden min-h-9 items-center rounded border border-border bg-white px-3 text-[13px] font-medium text-slate-900 transition-colors duration-150 hover:border-light-border-hover hover:bg-slate-50 sm:inline-flex"
              >
                {info.nextLabel} →
              </Link>
            ) : null}
          </div>
        </header>

        {/* Persistent labels from Blueprint Section 4.3 */}
        <div className="shrink-0">
          <PersistentLabels />
        </div>

        {/* Workflow stage indicator (Blueprint Section 4.3) */}
        <div className="shrink-0">
          <JourneyBar />
        </div>

        {/* Scrollable main content area only */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1200px]">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background">{children}</div>}>
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}
