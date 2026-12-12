import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export const FinalCta: React.FC = () => {
  return (
    <section className="w-full bg-[#111118] py-24 sm:py-28 text-white relative overflow-hidden" data-theme="dark">
      <div className="relative max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center gap-10 text-center">
        
        {/* Title: Matching Screenshot exactly */}
        <h2 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-[-0.03em] text-white">
          Get started with SEYVIXA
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
            Request a demo
          </a>
        </div>

        {/* Two Wide Action Cards: Matching Screenshot exactly */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-[840px] pt-4">
          
          {/* Card 1: GitHub / Issues */}
          <a
            href="https://github.com"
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
                Check the issues
              </h3>
              <p className="text-xs sm:text-sm text-[#8E8E9E] mt-0.5 font-sans">
                Open trust protocol & smart contracts on GitHub
              </p>
            </div>
          </a>

          {/* Card 2: Slack / Discord Community */}
          <a
            href="https://slack.com"
            target="_blank"
            rel="noopener noreferrer"
            className="p-5 sm:p-6 rounded-2xl bg-[#14151F] border border-[#232432] hover:border-[#3D3E52] transition-all flex items-center gap-4 text-left group"
          >
            <div className="shrink-0 text-white">
              {/* White Slack Logo matching screenshot */}
              <svg className="w-8 h-8 fill-white" viewBox="0 0 24 24">
                <path d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z" />
              </svg>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-white group-hover:text-[#9B8CFF] transition-colors">
                Join our Slack to ask questions
              </h3>
              <p className="text-xs sm:text-sm text-[#8E8E9E] mt-0.5 font-sans">
                12,830 developers & agent security engineers
              </p>
            </div>
          </a>

        </div>

        {/* Bottom Link: Matching Screenshot exactly */}
        <div className="pt-2">
          <a 
            href={consoleUrl("/workspace")} 
            className="text-xs sm:text-sm font-medium text-[#A0A0B0] hover:text-white transition-colors inline-flex items-center gap-1.5"
          >
            <span>Or read the docs</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>

      </div>
    </section>
  );
};
