import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export const LatestChangelogSection: React.FC = () => {
  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28 text-center">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        
        {/* Section 1: Latest in Cube / SEYVIXA (Exact Cube.dev Screenshot 6) */}
        <div className="space-y-8">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111118]">
            Latest in SEYVIXA
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-left">
            {/* Card 1: Apps */}
            <a href={consoleUrl("/settlement")} className="group space-y-3 block">
              <div className="w-full rounded-2xl overflow-hidden border border-[#2B2B3E] bg-[#161722] shadow-card aspect-[16/10] flex items-center justify-center transition-all group-hover:border-[#301934]">
                <img
                  src="https://static.cube.dev/blog/2026/11/apps-in-cube/cover.png"
                  alt="Introducing SEYVIXA Apps"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  loading="lazy"
                />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
                  Introducing SEYVIXA Apps
                </h3>
                <p className="text-xs text-[#707074] mt-0.5 font-mono">
                  November 19, 2026
                </p>
              </div>
            </a>

            {/* Card 2: ChatGPT */}
            <a href={consoleUrl("/trust")} className="group space-y-3 block">
              <div className="w-full rounded-2xl overflow-hidden border border-[#2B2B3E] bg-[#161722] shadow-card aspect-[16/10] flex items-center justify-center transition-all group-hover:border-[#301934]">
                <img
                  src="https://static.cube.dev/blog/2026/11/cube-in-chatgpt/cover-v2.png"
                  alt="SEYVIXA in ChatGPT"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  loading="lazy"
                />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
                  SEYVIXA in ChatGPT & MCP
                </h3>
                <p className="text-xs text-[#707074] mt-0.5 font-mono">
                  November 12, 2026
                </p>
              </div>
            </a>

            {/* Card 3: Data Model Factory */}
            <a href={consoleUrl("/trust")} className="group space-y-3 block">
              <div className="w-full rounded-2xl overflow-hidden border border-[#2B2B3E] bg-[#161722] shadow-card aspect-[16/10] flex items-center justify-center transition-all group-hover:border-[#301934]">
                <img
                  src="https://static.cube.dev/blog/2026/10/data-modeling-is-becoming-system-design/cover-v2.jpg"
                  alt="Building the Authority Model Factory"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  loading="lazy"
                />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
                  Building the Authority Model Factory
                </h3>
                <p className="text-xs text-[#707074] mt-0.5 font-mono">
                  October 29, 2026
                </p>
              </div>
            </a>
          </div>
        </div>

        {/* Section 2: Changelog (Exact layout from Cube.dev Screenshot 6) */}
        <div className="space-y-6 pt-6">
          <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111118]">
            Changelog
          </h3>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-left">
            {/* Pill 1 */}
            <div className="p-4 rounded-2xl bg-[#F8F8FC] border border-[#E8E8EE] space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-[#111118]">
                <span>SEYVIXA Apps</span>
              </div>
              <p className="text-[11px] text-[#707074] font-mono">
                November 20, 2026 <span className="text-[#301934] font-bold">New</span>
              </p>
            </div>

            {/* Pill 2 */}
            <div className="p-4 rounded-2xl bg-[#F8F8FC] border border-[#E8E8EE] space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-[#111118]">
                <span>SEYVIXA in ChatGPT</span>
              </div>
              <p className="text-[11px] text-[#707074] font-mono">
                November 13, 2026
              </p>
            </div>

            {/* Pill 3 */}
            <div className="p-4 rounded-2xl bg-[#F8F8FC] border border-[#E8E8EE] space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-[#111118]">
                <span>Cross-filtering</span>
              </div>
              <p className="text-[11px] text-[#707074] font-mono">
                November 7, 2026
              </p>
            </div>

            {/* Pill 4 */}
            <div className="p-4 rounded-2xl bg-[#F8F8FC] border border-[#E8E8EE] space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-[#111118]">
                <span>Voice input</span>
              </div>
              <p className="text-[11px] text-[#707074] font-mono">
                October 30, 2026
              </p>
            </div>
          </div>

          <div className="pt-2">
            <a 
              href={consoleUrl("/workspace")} 
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#301934] transition-colors"
            >
              <span>See what's new in SEYVIXA</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

      </div>
    </section>
  );
};
