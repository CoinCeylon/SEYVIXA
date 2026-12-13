import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';

export const UserStoriesSection: React.FC = () => {
  return (
    <section className="w-full bg-[#F8F8FC] border-b border-[#E8E8EE] py-14 sm:py-20 lg:py-28 text-left">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">

        {/* TOP LARGE CARD */}
        <div className="bg-white rounded-3xl border border-[#E8E8EE] p-5 sm:p-8 lg:p-12 shadow-card grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">

          {/* Left Column: Sector & Role (4 cols) */}
          <div className="lg:col-span-4 space-y-6 border-b lg:border-b-0 lg:border-r border-[#E8E8EE] pb-6 lg:pb-0 lg:pr-8">
            <div className="flex items-center gap-2">
              <span className="text-xl font-extrabold tracking-tight text-[#111118]">
                Ceylon Hospitality
              </span>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <img
                src="/avatars/avatar-ops.jpg"
                alt="Hotel Operations Lead"
                className="w-10 h-10 rounded-full object-cover border border-[#E8E8EE] shrink-0"
                loading="lazy"
              />
              <div>
                <h4 className="text-sm font-bold text-[#111118]">Hotel Operations Lead</h4>
                <p className="text-xs text-[#707074]">Hospitality Procurement Scenario</p>
              </div>
            </div>
          </div>

          {/* Right Column: Quote & Link (8 cols) */}
          <div className="lg:col-span-8 space-y-4 lg:pl-4">
            <blockquote className="text-base sm:text-lg text-[#111118] font-normal leading-relaxed">
              “The future of enterprise AI isn't an unchecked bot, it's governed autonomy. Large language models are becoming a commodity — the LLM is the engine, but the authority layer is the guardrail. A strict policy gateway is the difference between an unauthorized spend and a verified supplier purchase with a signed receipt. SEYVIXA gives us the foundation to make autonomous procurement safe for every business.”
            </blockquote>

            <a
              href={consoleUrl("/login?mode=signup")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111118] hover:text-[#61308C] pt-2"
            >
              <span>Explore the workflow</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

        </div>

        {/* BOTTOM ROW: 3 CARDS SIDE BY SIDE */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

          {/* Card 1: Policy & Security */}
          <div className="bg-white rounded-3xl border border-[#E8E8EE] p-7 shadow-card flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <span className="text-lg font-extrabold tracking-tight text-[#111118] block">
                Policy Gateway
              </span>
              <p className="text-xs text-[#55555C] leading-relaxed">
                “Without SEYVIXA, every AI agent needs custom permission checks and manual spend reviews across each tool. With SEYVIXA, scopes and LKR spend caps are enforced once in the Policy Gateway, and every downstream agent action is evaluated against those exact rules before execution.”
              </p>
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-[#F1F5F9]">
              <img
                src="/avatars/avatar-security.jpg"
                alt="Security Architect"
                className="w-9 h-9 rounded-full object-cover border border-[#E8E8EE] shrink-0"
                loading="lazy"
              />
              <div>
                <h4 className="text-xs font-bold text-[#111118]">Security Architect</h4>
                <p className="text-[11px] text-[#707074]">Zero-Trust Agent Governance</p>
              </div>
            </div>
          </div>

          {/* Card 2: Privacy & Compliance */}
          <div className="bg-white rounded-3xl border border-[#E8E8EE] p-7 shadow-card flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <span className="text-lg font-extrabold tracking-[0.06em] uppercase text-[#111118] block">
                MIDNIGHT ZK
              </span>
              <p className="text-xs text-[#55555C] leading-relaxed">
                “SEYVIXA becomes our single source of truth for supplier trust — combining SourceX AI discovery, QuoteShield authenticity checks, and Midnight zero-knowledge eligibility proofs. Procurement teams verify compliance in seconds without exposing private supplier documents.”
              </p>
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-[#F1F5F9]">
              <img
                src="/avatars/avatar-compliance.jpg"
                alt="Compliance Officer"
                className="w-9 h-9 rounded-full object-cover border border-[#E8E8EE] shrink-0"
                loading="lazy"
              />
              <div>
                <h4 className="text-xs font-bold text-[#111118]">Compliance Officer</h4>
                <p className="text-[11px] text-[#707074]">Privacy-Preserving Verification</p>
              </div>
            </div>
          </div>

          {/* Card 3: Settlement & Audit */}
          <div className="bg-white rounded-3xl border border-[#E8E8EE] p-7 shadow-card flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <span className="text-lg font-extrabold tracking-tight text-[#111118] block">
                Cardano Escrow
              </span>
              <p className="text-xs text-[#55555C] leading-relaxed">
                “SEYVIXA integrates Cardano Preprod Aiken escrow smoothly with owner-controlled CIP-30 wallet signing, locking funds until delivery is verified and issuing an Ed25519 signed digital receipt so finance teams get cryptographic proof without blockchain complexity.”
              </p>
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-[#F1F5F9]">
              <img
                src="/avatars/avatar-finance.jpg"
                alt="Finance Controller"
                className="w-9 h-9 rounded-full object-cover border border-[#E8E8EE] shrink-0"
                loading="lazy"
              />
              <div>
                <h4 className="text-xs font-bold text-[#111118]">Finance Controller</h4>
                <p className="text-[11px] text-[#707074]">On-Chain Settlement & Audit</p>
              </div>
            </div>
          </div>

        </div>

        {/* Centered link at bottom */}
        <div className="text-center pt-4">
          <a
            href={consoleUrl("/login?mode=signup")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#61308C] transition-colors"
          >
            <span>Try the governed procurement workflow</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>

      </div>
    </section>
  );
};
