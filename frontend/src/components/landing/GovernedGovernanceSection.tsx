import React, { useState } from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';

export const GovernedGovernanceSection: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'sourcex' | 'quoteshield' | 'midnight' | 'cardano'>('sourcex');

  const tabs = [
    {
      id: 'sourcex',
      label: 'SourceX AI',
      image: '/covers/tab-sourcex.png',
      href: '/workspace' as const,
      title: 'Live supplier discovery, defended against injection.',
      desc: "Search real Sri Lankan suppliers in plain English. SEYVIXA's SourceX AI extracts structured quotes while stripping prompt injections before any agent acts.",
      bullets: [
        'Live web supplier discovery with Gemini extraction',
        'Automatic prompt-injection and spoofing defense',
        'Owner-scoped supplier candidates ready for review',
      ],
      linkText: 'Learn more about SourceX AI',
    },
    {
      id: 'quoteshield',
      label: 'QuoteShield',
      image: '/covers/tab-quoteshield.png',
      href: '/trust' as const,
      title: 'Cryptographic quote verification and anomaly scoring.',
      desc: 'Inspect every supplier quotation before funds are reserved. QuoteShield verifies Ed25519 supplier signatures and flags unsigned or tampered revisions automatically.',
      bullets: [
        'Ed25519 signature verification per supplier quote',
        'Automatic tamper detection and risk scoring',
        'Side-by-side comparison grounded in policy rules',
      ],
      linkText: 'Learn more about QuoteShield',
    },
    {
      id: 'midnight',
      label: 'Midnight ZK',
      image: '/covers/tab-midnight.png',
      href: '/trust' as const,
      title: 'Zero-knowledge supplier compliance without data leaks.',
      desc: 'Verify that a supplier meets tax, licensing, and eligibility thresholds using Midnight Preview ZK circuits — without exposing private business records.',
      bullets: [
        'Selective disclosure powered by Midnight Compact',
        'Honest verification status tracked per procurement',
        'Audit-ready compliance proofs linked to receipts',
      ],
      linkText: 'Learn more about Midnight ZK',
    },
    {
      id: 'cardano',
      label: 'Cardano Escrow',
      image: '/covers/tab-cardano.png',
      href: '/settlement' as const,
      title: 'Owner-signed Aiken escrow and verifiable receipts.',
      desc: 'Lock test ADA into a non-custodial Cardano Preprod Aiken validator via CIP-30 Lace wallet, release on delivery, and generate an Ed25519 signed digital receipt.',
      bullets: [
        'Non-custodial CIP-30 browser wallet signing',
        'On-chain Aiken datum lock, release, and refund',
        'Tamper-evident Ed25519 receipt with 6-point check',
      ],
      linkText: 'Learn more about Cardano Escrow',
    },
  ];

  const currentTab = tabs.find((t) => t.id === activeTab) || tabs[0];

  const partnerLogos = [
    { name: 'WiX', src: 'https://static.cube.dev/companies/wix-dark.svg', height: 'h-6' },
    { name: 'Webflow', src: 'https://static.cube.dev/companies/webflow-dark.svg', height: 'h-5' },
    { name: 'INTUIT', src: 'https://static.cube.dev/companies/intuit-grayscale.svg', height: 'h-5' },
    { name: 'Alcon', src: 'https://static.cube.dev/companies/alcon-dark.svg', height: 'h-5' },
    { name: 'tubi', src: 'https://static.cube.dev/companies/tubi-dark.svg', height: 'h-6' },
    { name: 'freshworks', src: 'https://static.cube.dev/companies/welbee-dark.svg', height: 'h-5' },
  ];

  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-14 sm:py-20 lg:py-28 text-center">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">

        {/* Section Heading */}
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] font-medium">
            AGENT GOVERNANCE
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            Governed AI-native trust for your procurement team. <br />
            <span className="text-[#55555C] font-normal">
              SEYVIXA's authority layer keeps your policies consistent across every surface.
            </span>
          </h2>
        </div>

        {/* Pill Tab Switcher */}
        <div className="inline-flex flex-wrap justify-center items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl border border-[#E2E8F0] shadow-xs max-w-full">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as 'sourcex' | 'quoteshield' | 'midnight' | 'cardano')}
              className={`
                px-3.5 sm:px-5 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer
                ${activeTab === tab.id
                  ? 'bg-white text-[#111118] shadow-sm'
                  : 'text-[#707074] hover:text-[#111118]'
                }
              `}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content: Two Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center text-left pt-4">

          {/* Left Column (5 cols) */}
          <div className="lg:col-span-5 space-y-5">
            <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111118]">
              {currentTab.title}
            </h3>
            <p className="text-sm text-[#55555C] leading-relaxed">
              {currentTab.desc}
            </p>

            <ul className="space-y-3 text-xs font-semibold text-[#111118] pt-1">
              {currentTab.bullets.map((bullet, idx) => (
                <li key={idx} className="flex items-center gap-2.5">
                  <div className="w-4 h-4 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0">
                    ✓
                  </div>
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>

            <div className="pt-2">
              <a
                href={consoleUrl(currentTab.href)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#61308C] transition-colors"
              >
                <span>{currentTab.linkText}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Right Column: Studio-Framed SEYVIXA Product Preview */}
          <div className="lg:col-span-7 flex items-center justify-center">
            <div className="w-full rounded-2xl overflow-hidden border border-[#E8E8EE] shadow-card bg-[#F8F8FC]">
              <img
                src={currentTab.image}
                alt={currentTab.label}
                className="w-full h-auto object-contain transition-all duration-300"
                loading="lazy"
              />
            </div>
          </div>

        </div>

        {/* Bottom Brands Row */}
        <div className="pt-8 flex flex-wrap items-center justify-between gap-8 opacity-85 hover:opacity-100 transition-opacity">
          {partnerLogos.map((logo) => (
            <img
              key={logo.name}
              src={logo.src}
              alt={logo.name}
              className={`${logo.height} w-auto object-contain filter grayscale hover:grayscale-0 transition-all duration-200`}
              loading="lazy"
            />
          ))}
          <span className="text-xs font-medium text-[#707074]">and 50+</span>
        </div>

      </div>
    </section>
  );
};
