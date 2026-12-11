import React from 'react';
import { Network, Database, Layers } from 'lucide-react';
import { 
  OpenAIIcon, 
  ClaudeIcon, 
  GeminiIcon, 
  CardanoIcon, 
  MidnightIcon,
  MistralIcon,
  MetaIcon 
} from '../common/BrandLogos';

export const IntegrationStrip: React.FC = () => {
  const integrations = [
    { name: 'OpenAI', desc: 'GPT-4o & Assistants', icon: OpenAIIcon, color: '#10A37F' },
    { name: 'Anthropic', desc: 'Claude 3.5 & Sonnet', icon: ClaudeIcon, color: '#D97706' },
    { name: 'Google Gemini', desc: 'Gemini 2.5 & Flash', icon: GeminiIcon, color: '#38BDF8' },
    { name: 'Mistral AI', desc: 'Mistral Large & Nemo', icon: MistralIcon, color: '#FF7000' },
    { name: 'Meta Llama', desc: 'Llama 3.3 Open-Weights', icon: MetaIcon, color: '#0081FB' },
    { name: 'MCP Protocols', desc: 'Model Context Protocol', icon: Database, color: '#61308C' },
    { name: 'Cardano', desc: 'Smart Escrow Contracts', icon: CardanoIcon, color: '#0033ad' },
    { name: 'Midnight', desc: 'Zero-Knowledge Privacy', icon: MidnightIcon, color: '#61308C' },
  ];

  return (
    <section className="py-14 bg-[#F8F8FC] border-b border-[#E8E8EE]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <p className="text-xs font-mono uppercase tracking-widest text-[#707074] mb-3">
          UNIVERSAL COMPATIBILITY
        </p>
        <h2 className="text-xl sm:text-2xl font-bold text-[#111118]">
          One trust layer for your entire AI ecosystem.
        </h2>

        {/* Integration Grid with Real Logos */}
        <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {integrations.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.name}
                className="p-3.5 rounded-xl bg-white border border-[#E8E8EE] hover:border-[#61308C] hover:shadow-subtle transition-all duration-150 flex flex-col items-center justify-center text-center group"
              >
                <div className="w-8 h-8 rounded-lg bg-[#F8F8FC] group-hover:bg-[#F4EEFA] flex items-center justify-center transition-colors mb-2">
                  <Icon className="w-4 h-4 group-hover:scale-110 transition-transform" color={item.color} />
                </div>
                <span className="text-xs font-semibold text-[#111118] leading-tight">
                  {item.name}
                </span>
                <span className="text-[10px] text-[#9E9EA4] font-mono mt-0.5 leading-tight">
                  {item.desc}
                </span>
              </div>
            );
          })}
        </div>

        <p className="mt-6 text-[11px] text-[#9E9EA4] max-w-xl mx-auto">
          Compatible with major foundational models, subagent runtimes, open standards, and decentralized networks. Non-affiliated technical integration layer.
        </p>
      </div>
    </section>
  );
};
