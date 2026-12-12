import React, { useState } from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export const GovernedGovernanceSection: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'chat' | 'workbooks' | 'dashboards' | 'tools'>('chat');

  const tabs = [
    { 
      id: 'chat', 
      label: 'Analytics Chat',
      image: 'https://static.cube.dev/website-v2/home-v2/analytics-chat.jpg',
      title: 'Natural-language analytics, grounded in your model.',
      desc: "Ask questions in plain English. SEYVIXA's Analytics Chat builds queries against your semantic model — so answers are accurate, governed, and the same regardless of who asks.",
      bullets: [
        'Answers grounded in your semantic definitions',
        'Same answer wherever it\'s asked',
        'Governance flows through end to end'
      ],
      linkText: 'Learn more about Analytics Chat'
    },
    { 
      id: 'workbooks', 
      label: 'Workbooks',
      image: 'https://static.cube.dev/website-v2/home-v2/workbooks.jpg',
      title: 'Collaborative workbooks with verified data context.',
      desc: 'Explore, branch, and audit queries in visual workbooks. Data models and business metrics stay centrally defined and cryptographically version-controlled.',
      bullets: [
        'Interactive workbook canvas for teams',
        'Instant lineage and dependency trees',
        'Direct export to BI and automated agent pipelines'
      ],
      linkText: 'Learn more about Workbooks'
    },
    { 
      id: 'dashboards', 
      label: 'Dashboards',
      image: 'https://static.cube.dev/website-v2/home-v2/dashboards.jpg',
      title: 'Real-time governed dashboards for teams and agents.',
      desc: 'Deliver live dashboards that combine human analytics with autonomous agent triggers. Every widget is bound to non-tamperable metric definitions.',
      bullets: [
        'Sub-second query cache with Cube Store',
        'Multi-tenant role-based row security',
        'Automated alerts triggered on metric anomalies'
      ],
      linkText: 'Learn more about Dashboards'
    },
    { 
      id: 'tools', 
      label: 'AI in your tools',
      image: 'https://static.cube.dev/website-v2/home-v2/integrations.jpg',
      title: 'Connect AI agents and tools via Model Context Protocol.',
      desc: 'Bring governed semantic context directly to Claude, ChatGPT, Cursor, and custom autonomous agents without building custom connectors.',
      bullets: [
        'Native MCP server out of the box',
        'Universal REST, GraphQL and SQL APIs',
        'Seamless integration with your existing BI stack'
      ],
      linkText: 'Learn more about AI in your tools'
    },
  ];

  const currentTab = tabs.find(t => t.id === activeTab) || tabs[0];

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
        
        {/* Section Heading matching Screenshot 4 */}
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] font-medium">
            BUSINESS INTELLIGENCE
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            Governed AI-native BI for your data team. <br />
            <span className="text-[#55555C] font-normal">
              Cube's semantic layer keeps your definitions consistent across every surface.
            </span>
          </h2>
        </div>

        {/* Pill Tab Switcher (Matching Cube.dev exact pill tabs) */}
        <div className="inline-flex flex-wrap justify-center items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl border border-[#E2E8F0] shadow-xs max-w-full">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`
                px-3.5 sm:px-5 py-2 text-xs font-semibold rounded-lg transition-all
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

        {/* Tab Content: Two Columns matching Screenshot 4 */}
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
                href={consoleUrl("/trust")} 
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#61308C] transition-colors"
              >
                <span>{currentTab.linkText}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Right Column: Exact High-Res Tab Image from Cube.dev Screenshot 4 */}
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

        {/* Bottom Brands Row (Exact element from Screenshot 4) */}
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
