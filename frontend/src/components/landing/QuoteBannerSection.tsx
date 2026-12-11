import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

export const QuoteBannerSection: React.FC = () => {
  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20">
      <div className="max-w-[1020px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center text-center space-y-6">
        
        {/* Brand / Trust mark */}
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F8F8FC] border border-[#E8E8EE] text-xs font-mono text-[#111118]">
          <ShieldCheck className="w-4 h-4 text-[#27976B]" />
          <span>ENTERPRISE CISO VALIDATED // UNIHACK 2026</span>
        </div>

        {/* Quote */}
        <blockquote className="text-xl sm:text-2xl lg:text-3xl font-medium text-[#111118] tracking-tight leading-relaxed max-w-3xl">
          “SEYVIXA gave our enterprise the confidence to deploy multi-agent autonomous purchasing swarms. Having Cardano smart escrow and Midnight ZK privacy means our agents can never overspend or leak commercial secrets.”
        </blockquote>

        {/* Author & Link */}
        <div className="space-y-1">
          <p className="text-sm font-bold text-[#111118]">Dr. Samantha Weerasinghe</p>
          <p className="text-xs text-[#707074]">Chief Information Security Officer & AI Governance Lead</p>
        </div>

        <a 
          href={consoleUrl("/workspace")} 
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#61308C] hover:text-[#5349B5] pt-2"
        >
          <span>Read the architecture case study</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </a>

      </div>
    </section>
  );
};
