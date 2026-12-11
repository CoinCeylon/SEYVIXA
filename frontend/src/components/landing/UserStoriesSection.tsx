import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export const UserStoriesSection: React.FC = () => {
  return (
    <section className="w-full bg-[#F8F8FC] border-b border-[#E8E8EE] py-20 lg:py-28 text-left">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        
        {/* TOP LARGE CARD (Exact layout and assets from Cube.dev Screenshot 5) */}
        <div className="bg-white rounded-3xl border border-[#E8E8EE] p-8 lg:p-12 shadow-card grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          
          {/* Left Column: Brand & Reviewer (4 cols) */}
          <div className="lg:col-span-4 space-y-6 border-b lg:border-b-0 lg:border-r border-[#E8E8EE] pb-6 lg:pb-0 lg:pr-8">
            <div className="flex items-center gap-2">
              <img
                src="https://lgo0ecceic.ucarecd.net/cb047cb8-fc50-4ecb-ae94-d8238f39a62d/"
                alt="Brex logo"
                className="h-8 w-auto object-contain"
                loading="lazy"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <img
                src="https://static.cube.dev/people/dan-meshkov.jpg"
                alt="Dan Meshkov"
                className="w-10 h-10 rounded-full object-cover border border-[#E8E8EE]"
                loading="lazy"
              />
              <div>
                <h4 className="text-sm font-bold text-[#111118]">Dan Meshkov</h4>
                <p className="text-xs text-[#707074]">Staff Software Engineer at Brex</p>
              </div>
            </div>
          </div>

          {/* Right Column: Quote & Link (8 cols) */}
          <div className="lg:col-span-8 space-y-4 lg:pl-4">
            <blockquote className="text-base sm:text-lg text-[#111118] font-normal leading-relaxed">
              “The future of reporting isn't a chart, it's an insight. Large language models are becoming a commodity — the LLM is the engine, but the semantic layer is the map. A well-modeled ontology is the difference between 'I don't understand that question' and a correct, contextualized answer with a chart and a clear explanation. Cube gives us the foundation to make that real for every customer.”
            </blockquote>

            <a 
              href={consoleUrl("/workspace")} 
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111118] hover:text-[#301934] pt-2"
            >
              <span>Read the story</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

        </div>

        {/* BOTTOM ROW: 3 CARDS SIDE BY SIDE (Exact layout & avatars from Screenshot 5) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          
          {/* Card 1: Alcon */}
          <div className="bg-white rounded-3xl border border-[#E8E8EE] p-7 shadow-card flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <img
                src="https://lgo0ecceic.ucarecd.net/9fd18063-4467-474a-9083-ff3f5693e68e/"
                alt="Alcon logo"
                className="h-6 w-auto object-contain"
                loading="lazy"
              />
              <p className="text-xs text-[#55555C] leading-relaxed">
                “Without Cube, our data analysts might have to write 20 different queries for a single core business metric. With Cube, that metric is defined once in the data model, and every downstream tool uses that definition along with the associated calculation logic.”
              </p>
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-[#F1F5F9]">
              <img
                src="https://lgo0ecceic.ucarecd.net/15a10eb4-7479-420e-bc9f-fb3c456e794f/"
                alt="Dr. Jun Huang"
                className="w-9 h-9 rounded-full object-cover border border-[#E8E8EE]"
                loading="lazy"
              />
              <div>
                <h4 className="text-xs font-bold text-[#111118]">Dr. Jun Huang</h4>
                <p className="text-[11px] text-[#707074]">Global Head of Data Science at Alcon</p>
              </div>
            </div>
          </div>

          {/* Card 2: DRATA */}
          <div className="bg-white rounded-3xl border border-[#E8E8EE] p-7 shadow-card flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <img
                src="https://lgo0ecceic.ucarecd.net/1911baae-1e2d-40ae-9c36-39f1bb9fb7ec/"
                alt="DRATA logo"
                className="h-6 w-auto object-contain"
                loading="lazy"
              />
              <p className="text-xs text-[#55555C] leading-relaxed">
                “Cube becomes our single source of truth for metric definitions and powers everything from customer-facing dashboards to AI-driven quarterly business reviews. CSMs gain back dozens of hours each quarter, enabled by Cube's semantic layer and agentic analytics.”
              </p>
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-[#F1F5F9]">
              <img
                src="https://lgo0ecceic.ucarecd.net/48189733-1025-4a73-800d-157f461322dc/"
                alt="Anthony Cronander"
                className="w-9 h-9 rounded-full object-cover border border-[#E8E8EE]"
                loading="lazy"
              />
              <div>
                <h4 className="text-xs font-bold text-[#111118]">Anthony Cronander</h4>
                <p className="text-[11px] text-[#707074]">Senior Analytics Engineer at Drata</p>
              </div>
            </div>
          </div>

          {/* Card 3: Webflow */}
          <div className="bg-white rounded-3xl border border-[#E8E8EE] p-7 shadow-card flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <img
                src="https://cube.dev/images/logos/webflow-grayscale.svg"
                alt="Webflow logo"
                className="h-6 w-auto object-contain"
                loading="lazy"
              />
              <p className="text-xs text-[#55555C] leading-relaxed">
                “We integrated Cube Cloud smoothly with ClickHouse, leveraging both for fast query execution while maintaining the abstraction needed for different teams to access data without diving into database-specific complexities.”
              </p>
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-[#F1F5F9]">
              <img
                src="https://lgo0ecceic.ucarecd.net/cc8b179c-ce6a-446e-9b27-e7fe4acd60b0/"
                alt="Rocio Delgado"
                className="w-9 h-9 rounded-full object-cover border border-[#E8E8EE]"
                loading="lazy"
              />
              <div>
                <h4 className="text-xs font-bold text-[#111118]">Rocio Delgado</h4>
                <p className="text-[11px] text-[#707074]">Senior Engineering Manager at Webflow</p>
              </div>
            </div>
          </div>

        </div>

        {/* Centered link at bottom matching Screenshot 5 */}
        <div className="text-center pt-4">
          <a 
            href={consoleUrl("/workspace")} 
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#301934] transition-colors"
          >
            <span>Check out the rest of our user stories</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>

      </div>
    </section>
  );
};
