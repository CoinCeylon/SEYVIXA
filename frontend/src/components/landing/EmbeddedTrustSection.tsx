import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export const EmbeddedTrustSection: React.FC = () => {
  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16 text-left">
        
        {/* Split Grid matching Cube.dev Screenshot 3 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          
          {/* Left Column (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] font-medium">
              EMBEDDED ANALYTICS
            </div>
            
            <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.12]">
              Ship AI-powered analytics inside your product without rebuilding your BI stack.
            </h2>
            
            <p className="text-xl sm:text-2xl text-[#707074] font-normal leading-snug">
              Multi-tenant, governed, and built around the semantic layer.
            </p>
            
            <div className="pt-2">
              <a 
                href={consoleUrl("/workspace")} 
                className="inline-flex items-center gap-2 text-sm font-semibold text-[#111118] hover:text-[#301934] transition-colors group"
              >
                <span>Explore SEYVIXA embedded</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </a>
            </div>
          </div>

          {/* Right Column: Exact Cube.dev Image Asset from Screenshot 3 */}
          <div className="lg:col-span-7 flex items-center justify-center">
            <div className="w-full overflow-hidden rounded-2xl border border-[#E8E8EE] shadow-card bg-[#F8F8FC]">
              <img
                src="https://static.cube.dev/website-v2/home-v2/home-embedded-analytics.png"
                alt="Ship AI-powered analytics inside your product"
                className="w-full h-auto object-contain transition-transform duration-500 hover:scale-[1.01]"
                loading="lazy"
              />
            </div>
          </div>

        </div>

        {/* Bottom 4 Feature Links with Top Borders (Matching Screenshot 3 exactly) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 pt-8 border-t border-[#E8E8EE]">
          <a href={consoleUrl("/trust")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
              Analytics Chat API
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Build a fully custom AI analytics experience inside your application.
            </p>
          </a>

          <a href={consoleUrl("/settlement")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
              Embedded iframes
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Analytics Chat and Dashboard iframes — the fastest path to market.
            </p>
          </a>

          <a href={consoleUrl("/trust")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
              Creator Mode
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Full workbook and dashboard creation, embedded inside your product.
            </p>
          </a>

          <a href={consoleUrl("/settlement")} className="group space-y-1.5 block">
            <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors">
              Core Data APIs
            </h3>
            <p className="text-xs text-[#707074] leading-relaxed">
              Maximum control at the data layer: build any custom analytics UI.
            </p>
          </a>
        </div>

      </div>
    </section>
  );
};
