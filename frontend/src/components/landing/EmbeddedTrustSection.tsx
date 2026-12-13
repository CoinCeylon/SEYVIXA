import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';

export const EmbeddedTrustSection: React.FC = () => {
  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16 text-left">

        {/* Split Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">

          {/* Left Column (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] font-medium">
              EMBEDDED TRUST LAYER
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.12]">
              Ship governed AI agents inside your workflow without rebuilding security.
            </h2>

            <p className="text-xl sm:text-2xl text-[#707074] font-normal leading-snug">
              Owner-controlled, zero-knowledge verified, and built around the authority layer.
            </p>

            <div className="pt-2">
              <a
                href={consoleUrl("/login?mode=signup")}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[#111118] hover:text-[#61308C] transition-colors group"
              >
                <span>Explore SEYVIXA TrustOS</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </a>
            </div>
          </div>

          {/* Right Column: Layered SEYVIXA TrustOS Product Showcase */}
          <div className="lg:col-span-7 flex items-center justify-center">
            <div className="w-full overflow-hidden rounded-2xl border border-[#E8E8EE] shadow-card bg-[#F8F8FC]">
              <img
                src="/covers/seyvixa-embedded-trust.png"
                alt="SEYVIXA TrustOS — SourceX AI, Procurement Workspace, and Ed25519 Verifiable Receipts"
                className="w-full h-auto object-contain transition-transform duration-500 hover:scale-[1.01]"
                loading="lazy"
              />
            </div>
          </div>

        </div>

        {/* Bottom 4 Feature Links with Top Borders */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 pt-8 border-t border-[#E8E8EE]">
          <a href={consoleUrl("/trust")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#61308C] transition-colors">
              Policy Gateway API
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Evaluate every autonomous agent tool call against deterministic scopes and LKR spend caps.
            </p>
          </a>

          <a href={consoleUrl("/workspace")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#61308C] transition-colors">
              SourceX &amp; QuoteShield
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Discover live suppliers and verify Ed25519 quote integrity with built-in injection defense.
            </p>
          </a>

          <a href={consoleUrl("/trust")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#61308C] transition-colors">
              Midnight ZK Privacy
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Verify supplier eligibility through zero-knowledge proofs without exposing private records.
            </p>
          </a>

          <a href={consoleUrl("/settlement")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#61308C] transition-colors">
              Cardano Preprod Escrow
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Lock and release funds via owner-signed Aiken smart contracts with verifiable digital receipts.
            </p>
          </a>
        </div>

      </div>
    </section>
  );
};
