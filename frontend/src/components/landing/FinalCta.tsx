import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ShieldCheck } from 'lucide-react';

export const FinalCta: React.FC = () => {
  return (
    <section className="w-full bg-[#111118] py-24 sm:py-28 text-white relative overflow-hidden" data-theme="dark">
      <div className="relative max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center gap-10 text-center">
        
        {/* Title: Matching Screenshot exactly */}
        <h2 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-[-0.03em] text-white">
          Try the guesthouse purchase flow
        </h2>

        {/* Action Buttons: Matching Screenshot exactly */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <a 
            href={consoleUrl("/login?mode=signup")} 
            className="px-5 py-2.5 bg-white text-[#111118] rounded-lg text-sm font-semibold hover:bg-[#F0F0F5] transition-all shadow-xs"
          >
            Get started
          </a>
          <a 
            href="#diagram" 
            className="px-5 py-2.5 bg-[#161722] text-white border border-[#2B2B3E] rounded-lg text-sm font-semibold hover:bg-[#1E1F2E] hover:border-[#3D3E52] transition-all"
          >
            See how it works
          </a>
        </div>

        {/* Two Wide Action Cards: Matching Screenshot exactly */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-[840px] pt-4">
          
          {/* Card 1: GitHub / Issues */}
          <a
            href="https://github.com/CoinCeylon/SEYVIXA"
            target="_blank"
            rel="noopener noreferrer"
            className="p-5 sm:p-6 rounded-2xl bg-[#14151F] border border-[#232432] hover:border-[#3D3E52] transition-all flex items-center gap-4 text-left group"
          >
            <div className="shrink-0 text-white">
              <svg className="w-8 h-8 fill-white" viewBox="0 0 24 24">
                <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-white group-hover:text-[#9B8CFF] transition-colors">
                Read the code
              </h3>
              <p className="text-xs sm:text-sm text-[#8E8E9E] mt-0.5 font-sans">
                Gateway, escrow contract and receipt verifier on GitHub
              </p>
            </div>
          </a>

          {/* Card 2: Slack / Discord Community */}
          <a
            href={consoleUrl("/trust")}
            className="p-5 sm:p-6 rounded-2xl bg-[#14151F] border border-[#232432] hover:border-[#3D3E52] transition-all flex items-center gap-4 text-left group"
          >
            <div className="shrink-0 text-white">
              <ShieldCheck className="w-8 h-8 text-white" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-white group-hover:text-[#9B8CFF] transition-colors">
                Open the Trust Centre
              </h3>
              <p className="text-xs sm:text-sm text-[#8E8E9E] mt-0.5 font-sans">
                See gateway decisions and the supplier privacy panel
              </p>
            </div>
          </a>

        </div>

        {/* Bottom Link: Matching Screenshot exactly */}
        <div className="pt-2">
          <span className="text-xs sm:text-sm font-medium text-[#A0A0B0]">Test networks only. No real money. LKR budgets are simulated and test ADA is not payment for them.</span>
        </div>

      </div>
    </section>
  );
};
