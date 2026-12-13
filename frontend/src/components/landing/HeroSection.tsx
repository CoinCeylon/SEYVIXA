import React from 'react';
import { consoleUrl } from '../../lib/console';

export const HeroSection: React.FC = () => {
  return (
    <section className="w-full max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 flex flex-col items-center gap-10 text-left">
      
      {/* Top Heading Content (Exact Cube.dev 2-column flex layout) */}
      <div className="w-full flex flex-col gap-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 w-full">
          <div className="flex-1 max-w-[680px]">
            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-extrabold tracking-[-0.035em] text-[#111118] leading-[1.08] text-balance">
              AI Governance that keeps your business secure.
            </h1>
          </div>

          <div className="lg:max-w-[420px] pb-1 space-y-4">
            <p className="text-[17px] text-[#55555C] leading-[1.55] tracking-[-0.01em]">
              A trust layer for the AI agents that buy for your small hotel or guesthouse. Agents stay inside your limits, you approve the exact purchase, and payment is held in escrow until you accept. Test networks only.
            </p>
          </div>
        </div>

        {/* Buttons Row (Matching Cube.dev buttons exactly) */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a href={consoleUrl("/login?mode=signup")} className="cube-btn-primary">
            Get started
          </a>
          <a href="#diagram" className="cube-btn-secondary">
            See how it works
          </a>
        </div>
      </div>

      {/* Hero video: autoplay, muted, loop. No play button or modal. */}
      <div className="w-full relative rounded-2xl overflow-hidden border border-[#E8E8EE] bg-[#111118] shadow-card aspect-video max-h-[640px]">
        <video
          className="w-full h-full object-cover"
          src="/videos/seyvixa-hero.mp4"
          autoPlay
          muted
          loop
          playsInline
        />
      </div>

      {/* Built-with strip: text only, no customer logos */}
      <div className="w-full pt-6 pb-4 text-center">
        <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] mb-4 font-medium">
          BUILT FOR UNIHACK 2026 ON CARDANO PREPROD AND MIDNIGHT
        </div>
        <p className="text-xs text-[#707074]">Test networks only. LKR budgets are simulated. Test ADA is not payment for them.</p>
      </div>

    </section>
  );
};
