import React, { useState } from 'react';
import { consoleUrl } from '../lib/console';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { Logo } from '../components/common/Logo';
import { CookieConsent } from '../components/common/CookieConsent';
import { ChevronDown, Menu, X, Shield, Lock, ExternalLink, ArrowRight, Layers, FileCheck, DollarSign } from 'lucide-react';
import { CardanoIcon, MidnightIcon } from '../components/common/CryptoLogos';

interface SubNavItem {
  name: string;
  desc: string;
  href: string;
  icon?: React.ComponentType<{ className?: string }>;
}

interface NavItem {
  title: string;
  href?: string;
  dropdown?: SubNavItem[];
}

export const PublicLayout: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [mobileOpenGroup, setMobileOpenGroup] = useState<string | null>(null);

  const navItems: NavItem[] = [
    {
      title: 'Product',
      dropdown: [
        { name: 'AuthorityGraph', desc: 'Agent permission hierarchy and delegation control', href: '#diagram', icon: Layers },
        { name: 'Permission Passport', desc: 'Verifiable cryptographic agent capabilities', href: '#features', icon: Shield },
        { name: 'Guardian Firewall', desc: 'Real-time LLM execution inspection & blocking', href: '#features', icon: Lock },
        { name: 'MoneyGuard', desc: 'Autonomous spending limits & merchant controls', href: '#features', icon: DollarSign },
        { name: 'Proof-to-Release', desc: 'Cardano smart contract delivery escrow', href: '#blockchain', icon: CardanoIcon },
      ]
    },
    {
      title: 'Solutions',
      dropdown: [
        { name: 'Autonomous Enterprise Procurement', desc: 'Safe RFQ negotiation and supplier checkout', href: '#usecase' },
        { name: 'Multi-Agent Swarm Governance', desc: 'Prevent unauthorized delegation & privilege escalation', href: '#diagram' },
        { name: 'Financial Escrow Protection', desc: 'Smart contract fund locking until verified delivery', href: '#blockchain', icon: CardanoIcon },
        { name: 'Zero-Knowledge Privacy', desc: 'Selective credential disclosure powered by Midnight', href: '#blockchain', icon: MidnightIcon },
      ]
    },
    {
      title: 'AI Capabilities',
      href: '#ai-capabilities',
    },
    {
      title: 'Blog',
      href: '#latest',
    },
    {
      title: 'Demos',
      href: '#usecase',
    },
    {
      title: 'Pricing',
      href: '#pricing',
    },
    {
      title: 'Resources',
      dropdown: [
        { name: 'Architecture Whitepaper', desc: 'Technical overview of SEYVIXA trust layers', href: '#diagram' },
        { name: 'Cardano & Midnight Integration', desc: 'Decentralized trust specification', href: '#blockchain' },
        { name: 'TrustReplay Audits', desc: 'Verifiable agent action logs & compliance', href: '#features' },
      ]
    }
  ];

  return (
    <div className="min-h-screen bg-white text-[#111118] flex flex-col font-sans selection:bg-[#F4EEFA] selection:text-[#61308C]">
      {/* Top Announcement Bar (Cube.dev Style) */}
      <div className="bg-[#111118] text-white text-[11px] sm:text-xs py-2 px-3 sm:px-4 border-b border-[#23232F] text-center flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <span className="inline-block w-2 h-2 rounded-full bg-[#27976B] animate-pulse shrink-0" />
        <span className="text-[#9E9EA4]">UniHack 2026:</span>
        <span className="font-medium text-white">Universal AI Agent Trust Infrastructure is Live.</span>
        <a href={consoleUrl("/workspace")} className="text-[#9B8CFF] hover:underline font-semibold inline-flex items-center gap-1 whitespace-nowrap">
          Launch Console <ArrowRight className="w-3 h-3" />
        </a>
      </div>

      {/* Main Header (Exact Cube.dev 64px Header) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E8E8EE] transition-all">
        <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Logo */}
          <div className="flex items-center gap-8">
            <Logo size="md" />

            {/* Desktop Navigation Links */}
            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => (
                <div 
                  key={item.title} 
                  className="relative"
                  onMouseEnter={() => item.dropdown && setActiveDropdown(item.title)}
                  onMouseLeave={() => setActiveDropdown(null)}
                >
                  {item.dropdown ? (
                    <button className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-[#707074] hover:text-[#111118] transition-colors rounded-md hover:bg-[#F8F8FC]">
                      <span>{item.title}</span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                    </button>
                  ) : (
                    <a 
                      href={item.href}
                      className="px-3 py-1.5 text-sm font-medium text-[#707074] hover:text-[#111118] transition-colors rounded-md hover:bg-[#F8F8FC]"
                    >
                      {item.title}
                    </a>
                  )}

                  {/* Dropdown Menu */}
                  {item.dropdown && activeDropdown === item.title && (
                    <div className="absolute top-full left-0 w-72 pt-2 z-50">
                      <div className="bg-white rounded-xl border border-[#E8E8EE] shadow-xl p-2 animate-in fade-in slide-in-from-top-2 duration-150 text-left">
                        {item.dropdown.map((subItem) => {
                          const Icon = subItem.icon || Shield;
                          return (
                            <a
                              key={subItem.name}
                              href={subItem.href}
                              onClick={() => setActiveDropdown(null)}
                              className="flex items-start gap-3 p-2.5 rounded-lg hover:bg-[#F8F8FC] transition-colors group"
                            >
                              <div className="w-8 h-8 rounded-md bg-[#F4EEFA]/60 text-[#61308C] flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-[#61308C] group-hover:text-white transition-colors">
                                <Icon className="w-4 h-4" />
                              </div>
                              <div>
                                <p className="text-xs font-semibold text-[#111118] group-hover:text-[#61308C] transition-colors">
                                  {subItem.name}
                                </p>
                                <p className="text-[11px] text-[#707074] leading-relaxed mt-0.5">
                                  {subItem.desc}
                                </p>
                              </div>
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </nav>
          </div>

          {/* Right Action Buttons */}
          <div className="hidden sm:flex items-center gap-4">
            <a href={consoleUrl("/login")} className="text-sm font-semibold text-[#111118] hover:text-[#61308C] transition-colors">
              Sign In
            </a>
            <a href={consoleUrl("/login?mode=signup")} className="cube-btn-primary">
              Get started
            </a>
          </div>

          {/* Mobile Menu Button */}
          <div className="flex md:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#707074] hover:text-[#111118] hover:bg-[#F8F8FC]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden max-h-[calc(100vh-4rem)] overflow-y-auto border-b border-[#E8E8EE] bg-white px-4 pt-2 pb-5 space-y-3 shadow-lg text-left">
            <nav className="divide-y divide-[#F0F0F5]">
              {navItems.map((item) => (
                <div key={item.title} className="py-2">
                  {item.dropdown ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setMobileOpenGroup((prev) => (prev === item.title ? null : item.title))
                        }
                        className="w-full flex items-center justify-between text-sm font-medium text-[#111118] hover:text-[#61308C] py-1"
                      >
                        <span>{item.title}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-[#707074] transition-transform duration-150 ${
                            mobileOpenGroup === item.title ? 'rotate-180 text-[#61308C]' : ''
                          }`}
                        />
                      </button>
                      {mobileOpenGroup === item.title && (
                        <div className="mt-1.5 pl-3 space-y-2 pb-1">
                          {item.dropdown.map((sub) => (
                            <a
                              key={sub.name}
                              href={sub.href}
                              onClick={() => {
                                setMobileMenuOpen(false);
                                setMobileOpenGroup(null);
                              }}
                              className="block text-sm text-[#555562] hover:text-[#61308C]"
                            >
                              {sub.name}
                            </a>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <a
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="block text-sm font-medium text-[#111118] hover:text-[#61308C] py-1"
                    >
                      {item.title}
                    </a>
                  )}
                </div>
              ))}
            </nav>

            <div className="flex flex-col gap-2 pt-2">
              <a href={consoleUrl("/login")} onClick={() => setMobileMenuOpen(false)} className="cube-btn-secondary w-full text-center">
                Sign In
              </a>
              <a href={consoleUrl("/login?mode=signup")} onClick={() => setMobileMenuOpen(false)} className="cube-btn-primary w-full text-center">
                Get started
              </a>
            </div>
          </div>
        )}
      </header>

      {/* Main Page Outlet */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* Enterprise SaaS Footer (Cube.dev exact element) */}
      <footer className="bg-white border-t border-[#E8E8EE] pt-16 pb-12 text-[#111118] text-left">
        <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8 lg:gap-12 pb-12 border-b border-[#E8E8EE]">
            {/* Brand column */}
            <div className="col-span-2 space-y-4">
              <Logo size="lg" />
              <p className="t-eyebrow text-[#61308C]">
                Universal AI Agent Trust Infrastructure
              </p>
              <p className="text-sm text-[#707074] leading-relaxed max-w-sm">
                Your AI. Your Rules. Every Action Accountable. SEYVIXA governs external and custom AI agents with real-time authority graphs, guardian firewalls, and blockchain-backed financial escrow.
              </p>
              
              {/* Trust Badges */}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-medium bg-[#F8F8FC] border border-[#E8E8EE] text-[#111118]">
                  <span className="w-2 h-2 rounded-full bg-[#27976B]" /> Cardano Preprod Escrow
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-medium bg-[#F8F8FC] border border-[#E8E8EE] text-[#111118]">
                  <span className="w-2 h-2 rounded-full bg-[#61308C]" /> Midnight ZK Privacy
                </span>
              </div>
            </div>

            {/* Platform column */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#111118] mb-4">
                Platform
              </h4>
              <ul className="space-y-2.5 text-sm text-[#707074]">
                <li><a href={consoleUrl("/workspace")} className="hover:text-[#111118] transition-colors">Overview</a></li>
                <li><a href={consoleUrl("/workspace")} className="hover:text-[#111118] transition-colors">Agent Gateway</a></li>
                <li><a href={consoleUrl("/trust")} className="hover:text-[#111118] transition-colors">AuthorityGraph</a></li>
                <li><a href={consoleUrl("/trust")} className="hover:text-[#111118] transition-colors">Security Center</a></li>
                <li><a href={consoleUrl("/workspace")} className="hover:text-[#111118] transition-colors">MoneyGuard</a></li>
                <li><a href={consoleUrl("/settlement")} className="hover:text-[#111118] transition-colors flex items-center gap-1.5"><CardanoIcon className="w-3.5 h-3.5" color="#0033ad" /><span>Cardano Escrow</span></a></li>
              </ul>
            </div>

            {/* Resources column */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#111118] mb-4">
                Resources
              </h4>
              <ul className="space-y-2.5 text-sm text-[#707074]">
                <li><a href="#diagram" className="hover:text-[#111118] transition-colors">Documentation</a></li>
                <li><a href="#blockchain" className="hover:text-[#111118] transition-colors">Developers & APIs</a></li>
                <li><a href={consoleUrl("/settlement")} className="hover:text-[#111118] transition-colors flex items-center gap-1.5"><MidnightIcon className="w-3.5 h-3.5 text-[#111118]" /><span>Midnight ZK Privacy</span></a></li>
                <li><a href={consoleUrl("/workspace")} className="hover:text-[#111118] transition-colors">Audit & Reports</a></li>
                <li><Link to="/login" className="hover:text-[#111118] transition-colors">Security Whitepaper</Link></li>
              </ul>
            </div>

            {/* Company column */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#111118] mb-4">
                Company
              </h4>
              <ul className="space-y-2.5 text-sm text-[#707074]">
                <li><span className="text-[#111118] font-medium">AgniX Team</span></li>
                <li><span className="text-xs text-[#707074]">UniHack 2026</span></li>
                <li><a href="#about" className="hover:text-[#111118] transition-colors">About Us</a></li>
                <li><a href="#privacy" className="hover:text-[#111118] transition-colors">Privacy Policy</a></li>
                <li><a href="#terms" className="hover:text-[#111118] transition-colors">Terms of Service</a></li>
                <li><a href="#contact" className="hover:text-[#111118] transition-colors">Contact Engineering</a></li>
              </ul>
            </div>
          </div>

          {/* Bottom copyright row */}
          <div className="pt-8 flex flex-col sm:flex-row items-center justify-between text-xs text-[#707074] gap-4 text-center sm:text-left">
            <p>© 2026 SEYVIXA Infrastructure by AgniX. All rights reserved.</p>
            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-6 gap-y-2">
              <button 
                type="button"
                onClick={() => {
                  localStorage.removeItem('seyvixa_cookie_consent');
                  window.location.reload();
                }}
                className="hover:text-[#111118] cursor-pointer transition-colors"
              >
                Cookie Preferences
              </button>
              <span className="hover:text-[#111118] cursor-pointer">Security Center</span>
              <span className="hover:text-[#111118] cursor-pointer">Compliance & SOC2</span>
              <span className="hover:text-[#111118] cursor-pointer flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#27976B]" />
                All Systems Operational
              </span>
            </div>
          </div>
        </div>
      </footer>

      {/* Cube.dev Exact Cookie Consent Manager */}
      <CookieConsent />
    </div>
  );
};
