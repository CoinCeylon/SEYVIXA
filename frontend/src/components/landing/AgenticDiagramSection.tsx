import React from 'react';
import { Logo } from '../common/Logo';

export const AgenticDiagramSection: React.FC = () => {
  return (
    <section id="diagram" className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-14 sm:py-20 lg:py-28 relative text-center">
      
      {/* Embedded CSS for the animated dash connectors & loop ring mask */}
      <style>{`
        @keyframes cube-dash-flow {
          to {
            stroke-dashoffset: -8px;
          }
        }
        .cube-connector-path {
          fill: none;
          stroke: #111118;
          stroke-width: 1.5;
          stroke-linecap: round;
          stroke-dasharray: 2 6;
          animation: cube-dash-flow 1s linear infinite;
        }
        .cube-loop-ring {
          position: absolute;
          top: 50%;
          left: 50%;
          width: 221px;
          height: 221px;
          background: conic-gradient(from 0deg, #FFFFFF, rgba(255, 255, 255, 0.2));
          border-radius: 50%;
          transform: translate(-50%, -50%);
          -webkit-mask: radial-gradient(closest-side, transparent calc(100% - 8.5px), #000000 calc(100% - 7.5px));
          mask: radial-gradient(closest-side, transparent calc(100% - 8.5px), #000000 calc(100% - 7.5px));
        }
      `}</style>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center gap-12">
        
        {/* Section Heading matching Cube.dev exactly */}
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] font-medium">
            THE NEXT GENERATION OF BI
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            The business intelligence built for AI agents. <br />
            And the humans they work with.
          </h2>
          <p className="text-[17px] text-[#55555C] leading-[1.55] max-w-2xl mx-auto">
            As AI agents become more autonomous, they run more operations and make more decisions without waiting for a person. SEYVIXA gives them governed, reliable business execution through MCP and APIs — so every decision is grounded in trusted context.
          </p>
        </div>

        {/* Eyebrow Label above Center Card */}
        <div className="text-[11px] font-mono uppercase text-[#707074] tracking-[0.12em] font-semibold -mb-4">
          SEYVIXA AGENTIC BI
        </div>

        {/* The Exact 5-Column Grid Layout from Cube.dev (minmax(200px,260px) 1fr 540px 1fr minmax(200px,260px)) */}
        <div className="w-full max-w-[1248px] grid grid-cols-1 lg:grid-cols-[minmax(220px,260px)_minmax(48px,1fr)_540px_minmax(48px,1fr)_minmax(220px,260px)] items-center gap-6 lg:gap-0 text-left">
          
          {/* COLUMN 1: REQUESTS AND TRIGGERS */}
          <div className="flex flex-col gap-3 justify-center pb-0 lg:pb-10">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#707074] font-medium text-center mb-1">
              REQUESTS AND TRIGGERS
            </div>

            {/* Card 1: Human request */}
            <div className="flex flex-col justify-center min-h-[96px] p-4 bg-[#F8F8FC] border border-[#E8E8EE] rounded-xl hover:bg-white hover:border-[#D0CEF2] transition-colors">
              <div className="flex gap-2 text-[#111118] mb-1.5">
                <svg className="w-5 h-5 text-[#707074]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 21V19C6 17.9391 6.42143 16.9217 7.17157 16.1716C7.92172 15.4214 8.93913 15 10 15H14C15.0609 15 16.0783 15.4214 16.8284 16.1716C17.5786 16.9217 18 17.9391 18 19V21" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>
              <div className="flex flex-col">
                <strong className="text-sm font-bold text-[#111118]">Human request</strong>
                <small className="text-xs text-[#707074] mt-0.5">Question or instruction</small>
              </div>
            </div>

            {/* Card 2: Schedule or trigger */}
            <div className="flex flex-col justify-center min-h-[96px] p-4 bg-[#F8F8FC] border border-[#E8E8EE] rounded-xl hover:bg-white hover:border-[#D0CEF2] transition-colors">
              <div className="flex gap-2 text-[#111118] mb-1.5">
                <svg className="w-5 h-5 text-[#707074]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 6v6l4 2" />
                </svg>
              </div>
              <div className="flex flex-col">
                <strong className="text-sm font-bold text-[#111118]">Schedule or trigger</strong>
                <small className="text-xs text-[#707074] mt-0.5">Routine check or data change</small>
              </div>
            </div>

            {/* Card 3: Agent request with Anthropic & OpenAI marks */}
            <div className="flex flex-col justify-center min-h-[96px] p-4 bg-[#F8F8FC] border border-[#E8E8EE] rounded-xl hover:bg-white hover:border-[#D0CEF2] transition-colors">
              <div className="flex items-center gap-1.5 mb-1.5">
                {/* Anthropic Claude mark */}
                <svg className="w-5 h-5 text-[#CC7C5E]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6.53 14.52L10.07 12.5l.06-.18-.06-.1H9.9l-.6-.04-2.02-.05-1.75-.08-1.7-.1-.43-.1L3 11.34l.04-.27.36-.25.52.05 1.14.08 1.7.12 1.24.07 1.84.2h.3l.04-.12-.1-.08-.08-.07-1.77-1.22-1.91-1.3-1-.74-.54-.37-.27-.36-.12-.77.5-.55.65.05.17.04.67.53 1.43 1.13 1.87 1.4.27.23.11-.08.01-.06-.12-.2-1.02-1.88-1.08-1.9-.49-.8-.13-.47a1.6 1.6 0 0 1 0-.56l.56-.78.3-.1.75.1.32.28.46 1.08.75 1.7 1.17 2.32.34.69.18.63.07.2h.12v-.11l.1-1.31.18-1.6.17-2.06.06-.58.28-.7.56-.37.44.21.36.53-.05.34-.21 1.41-.42 2.22-.27 1.49h.16l.18-.19.74-1 .74-.95.55-.63.64-.69.41-.33h.77l.57.86-.25.89-.8 1.03-.66.87-.95 1.3-.59 1.04.05.08.14-.01 2.14-.46 1.16-.22 1.38-.24.62.3.07.3-.25.62-1.48.37-1.73.35-2.58.62-.03.03.04.04 1.16.12.5.02h1.21l2.27.18.59.4.35.48-.06.38-.91.47-1.23-.3-2.87-.7-1-.25h-.13v.08l.82.82 1.5 1.38 1.88 1.78.1.45-.25.34-.25-.03-1.66-1.27-.64-.57-1.44-1.24h-.1v.13l.34.5 1.76 2.7.09.82-.13.27-.45.17-.5-.1-1.03-1.47-1.06-1.66-.86-1.48-.1.06-.5 5.55-.24.28-.55.22-.45-.36-.24-.57.24-1.13.29-1.47.24-1.17.21-1.45.13-.49v-.03l-.1.01-1.08 1.5-1.64 2.26-1.3 1.41-.3.13-.54-.28.05-.5.3-.46 1.79-2.32 1.08-1.44.7-.83-.01-.12h-.04l-4.76 3.15-.85.11-.36-.35.04-.57.18-.19 1.43-1z" />
                </svg>
                {/* OpenAI mark */}
                <svg className="w-5 h-5 text-[#10A37F]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M19.79 10.15a4.78 4.78 0 0 0-.4-3.76 4.9 4.9 0 0 0-4.93-2.22 4.94 4.94 0 0 0-7.79 1.66 4.9 4.9 0 0 0-3.03 2.22 4.93 4.93 0 0 0 .57 5.43 4.8 4.8 0 0 0 .39 3.76 4.9 4.9 0 0 0 4.94 2.22 4.9 4.9 0 0 0 3.41 1.54c1.99 0 3.76-1.29 4.37-3.2a4.9 4.9 0 0 0 3.03-2.22 4.93 4.93 0 0 0-.58-5.43zm-6.84 9.66c-.8 0-1.57-.28-2.18-.8l.2-.12 3.63-2.1a.95.95 0 0 0 .47-.82v-5.12l1.53.88v4.25a3.03 3.03 0 0 1-3.65 3.03zm-7.3-3.48a3.02 3.02 0 0 1-.39-3.63l.2.12 3.63 2.1c.25.14.41.41.41.7v5.13l-1.54-.89v-4.25c0-.46-.11-.9-.31-1.28zm-1.12-7.8c.4-.7 1.02-1.22 1.77-1.5v4.44c0 .29.16.55.41.7l3.63 2.1-1.54.89-3.68-2.13a3.04 3.04 0 0 1-.59-4.5zm11.33 2.65l-3.63-2.1a.95.95 0 0 0-.95 0L8.65 10.6l-1.53-.88 3.63-2.1a3.05 3.05 0 0 1 4.54 1.48c.2.38.31.82.31 1.28v.8zm2.66 4.4c0 .8-.28 1.57-.8 2.18l-.2-.12-3.63-2.1a.95.95 0 0 0-.47-.82v-5.12l1.54.88v4.25c.01.46.12.9.32 1.28l.24.47zm-5.7-1.08l-2.02-1.17 2.02-1.16 2.02 1.16-2.02 1.17z" />
                </svg>
              </div>
              <div className="flex flex-col">
                <strong className="text-sm font-bold text-[#111118]">Agent request</strong>
                <small className="text-xs text-[#707074] mt-0.5">Claude, Codex, or a custom agent</small>
              </div>
            </div>
          </div>

          {/* COLUMN 2: ANIMATED SVG CONNECTOR INCOMING (Exact SVG from Cube.dev) */}
          <div className="hidden lg:flex items-center justify-center w-full h-full px-1">
            <svg className="w-full h-[236px] overflow-visible pointer-events-none" viewBox="0 0 94 236" preserveAspectRatio="none">
              <path className="cube-connector-path" d="M0 0.5H39.5A8 8 0 0 1 47.5 8.5V86.5A8 8 0 0 0 55.5 94.5H94" />
              <path className="cube-connector-path" d="M0 118.5H94" />
              <path className="cube-connector-path" d="M0 235.5H39.5A8 8 0 0 0 47.5 227.5V149.5A8 8 0 0 1 55.5 141.5H94" />
            </svg>
          </div>

          {/* COLUMN 3: THE DARK AUTONOMOUS LOOP PANEL (540px wide, 520px high) */}
          <div className="agentic-loop-card w-full h-[520px] bg-[#111118] text-white rounded-[24px] border border-[#2B2B3E] shadow-2xl flex flex-col items-center justify-between overflow-hidden relative">
            
            {/* Top Badge Plate (Exact SVG Cutout from Cube.dev) */}
            <div className="relative flex-none w-[186px] h-[46px] -mt-px">
              <svg className="w-full h-full" viewBox="0 0 186 46" fill="none">
                <path d="M24 26.8V19.2C24 12.4794 24 9.11905 22.6921 6.55211C21.5416 4.29417 19.7058 2.4584 17.4479 1.30792C14.8809 0 11.5206 0 4.8 0H181.2C174.479 0 171.119 0 168.552 1.30792C166.294 2.4584 164.458 4.29417 163.308 6.55211C162 9.11905 162 12.4794 162 19.2V26.8C162 33.5206 162 36.8809 160.692 39.4479C159.542 41.7058 157.706 43.5416 155.448 44.6921C152.881 46 149.521 46 142.8 46H43.2C36.4794 46 33.1191 46 30.5521 44.6921C28.2942 43.5416 26.4584 41.7058 25.3079 39.4479C24 36.8809 24 33.5206 24 26.8Z" fill="#FFFFFF" />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <Logo size="sm" showWordmark={true} to="" />
              </div>
            </div>

            {/* Loop Area: 454px by 318px stage */}
            <div className="relative flex flex-1 items-center justify-center w-full min-h-0 overflow-hidden">
              <div className="agentic-loop-stage relative w-[454px] h-[318px] shrink-0">
                
                {/* 1. Loop Ring with Conic Gradient & Radial Mask */}
                <div className="cube-loop-ring" />

                {/* 2. Four Loop Directional Arrows */}
                {/* Arrow NE */}
                <span className="absolute top-1/2 left-1/2 w-4 h-4 text-[#111118]" style={{ transform: 'translate(-50%, -50%) translate(74px, -77px) rotate(90deg)' }}>
                  <svg viewBox="0 0 17 17" fill="none" className="w-full h-full stroke-current" strokeWidth="2">
                    <path d="M0 1H16V17" />
                  </svg>
                </span>

                {/* Arrow SE */}
                <span className="absolute top-1/2 left-1/2 w-4 h-4 text-[#111118]" style={{ transform: 'translate(-50%, -50%) translate(82px, 68px) rotate(180deg)' }}>
                  <svg viewBox="0 0 17 17" fill="none" className="w-full h-full stroke-current" strokeWidth="2">
                    <path d="M0 1H16V17" />
                  </svg>
                </span>

                {/* Arrow SW */}
                <span className="absolute top-1/2 left-1/2 w-4 h-4 text-[#111118]" style={{ transform: 'translate(-50%, -50%) translate(-74px, 76px) rotate(-90deg)' }}>
                  <svg viewBox="0 0 17 17" fill="none" className="w-full h-full stroke-current" strokeWidth="2">
                    <path d="M0 1H16V17" />
                  </svg>
                </span>

                {/* Arrow NW */}
                <span className="absolute top-1/2 left-1/2 w-4 h-4 text-[#111118]" style={{ transform: 'translate(-50%, -50%) translate(-82px, -69px)' }}>
                  <svg viewBox="0 0 17 17" fill="none" className="w-full h-full stroke-current" strokeWidth="2">
                    <path d="M0 1H16V17" />
                  </svg>
                </span>

                {/* 3. Four Number Steps (1, 2, 3, 4) in purple circles */}
                <span className="absolute top-1/2 left-1/2 flex items-center justify-center w-10 h-10 font-bold text-sm text-[#111118] bg-[#C4B5FD] border-2 border-[#111118] rounded-full shadow-xs" style={{ transform: 'translate(-50%, -50%) translateY(-106px)' }}>
                  1
                </span>
                <span className="absolute top-1/2 left-1/2 flex items-center justify-center w-10 h-10 font-bold text-sm text-[#111118] bg-[#C4B5FD] border-2 border-[#111118] rounded-full shadow-xs" style={{ transform: 'translate(-50%, -50%) translate(104px)' }}>
                  2
                </span>
                <span className="absolute top-1/2 left-1/2 flex items-center justify-center w-10 h-10 font-bold text-sm text-[#111118] bg-[#C4B5FD] border-2 border-[#111118] rounded-full shadow-xs" style={{ transform: 'translate(-50%, -50%) translateY(107px)' }}>
                  3
                </span>
                <span className="absolute top-1/2 left-1/2 flex items-center justify-center w-10 h-10 font-bold text-sm text-[#111118] bg-[#C4B5FD] border-2 border-[#111118] rounded-full shadow-xs" style={{ transform: 'translate(-50%, -50%) translate(-105px)' }}>
                  4
                </span>

                {/* 4. Four Stage Labels */}
                {/* North: Understand request */}
                <span className="absolute left-1/2 text-center text-xs font-semibold text-white tracking-tight" style={{ top: 'calc(50% - 152px)', width: '180px', transform: 'translateX(-50%)' }}>
                  Understand request
                </span>

                {/* East: Work on data model */}
                <span className="absolute text-left text-xs font-semibold text-white tracking-tight leading-snug" style={{ top: 'calc(50% - 18px)', left: 'calc(50% + 146px)', width: '90px' }}>
                  Work on <br /> data model
                </span>

                {/* South: Run analysis */}
                <span className="absolute left-1/2 text-center text-xs font-semibold text-white tracking-tight" style={{ top: 'calc(50% + 136px)', width: '180px', transform: 'translateX(-50%)' }}>
                  Run analysis
                </span>

                {/* West: Produce result */}
                <span className="absolute text-right text-xs font-semibold text-white tracking-tight leading-snug" style={{ top: 'calc(50% - 18px)', right: 'calc(50% + 146px)', width: '90px' }}>
                  Produce <br /> result
                </span>

                {/* 5. Center Title: Autonomous loop */}
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[152px] text-center font-medium text-lg leading-tight text-[#C4B5FD]">
                  Autonomous <br /> loop
                </div>

              </div>
            </div>

            {/* Bottom 3 White Pills: Semantic model | Business context | Governance + permissions */}
            <div className="w-full flex gap-1.5 sm:gap-2 px-3 sm:px-5 pb-4 sm:pb-5 flex-none">
              <span className="flex-1 flex items-center justify-center py-2 sm:py-2.5 px-1.5 sm:px-2 bg-white text-[#111118] text-[11px] sm:text-xs font-semibold rounded-xl text-center leading-tight shadow-xs">
                Semantic model
              </span>
              <span className="flex-1 flex items-center justify-center py-2 sm:py-2.5 px-1.5 sm:px-2 bg-white text-[#111118] text-[11px] sm:text-xs font-semibold rounded-xl text-center leading-tight shadow-xs">
                Business context
              </span>
              <span className="flex-1 flex items-center justify-center py-2 sm:py-2.5 px-1.5 sm:px-2 bg-white text-[#111118] text-[11px] sm:text-xs font-semibold rounded-xl text-center leading-tight shadow-xs">
                Governance + permissions
              </span>
            </div>

          </div>

          {/* COLUMN 4: ANIMATED SVG CONNECTOR OUTGOING (Exact SVG from Cube.dev) */}
          <div className="hidden lg:flex items-center justify-center w-full h-full px-1">
            <svg className="w-full h-[208px] overflow-visible pointer-events-none" viewBox="0 0 94 208" preserveAspectRatio="none">
              <path className="cube-connector-path" d="M0 92.5H40.5A6 6 0 0 0 46.5 86.5V6.5A6 6 0 0 1 52.5 0.5H94" />
              <path className="cube-connector-path" d="M0 115.5H40.5A6 6 0 0 1 46.5 121.5V201.5A6 6 0 0 0 52.5 207.5H94" />
            </svg>
          </div>

          {/* COLUMN 5: RESULTS */}
          <div className="flex flex-col gap-4 justify-center pb-0 lg:pb-10">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#707074] font-medium text-center mb-1">
              RESULTS
            </div>

            {/* Section 1: For humans */}
            <div className="flex flex-col">
              <span className="flex items-center justify-center w-[120px] h-7 px-2.5 text-[11px] font-mono font-bold uppercase tracking-wider bg-[#DCCBBB] text-[#111118] rounded-t-lg">
                FOR HUMANS
              </span>
              <div className="flex flex-col justify-center min-h-[96px] p-4 bg-[#F8F8FC] border border-[#E8E8EE] rounded-b-xl rounded-tr-xl hover:bg-white hover:border-[#D0CEF2] transition-colors">
                <div className="text-[#111118] mb-1.5">
                  <svg className="w-5 h-5 text-[#707074]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="12" width="4" height="8" rx="1" />
                    <rect x="10" y="8" width="4" height="12" rx="1" />
                    <rect x="17" y="4" width="4" height="16" rx="1" />
                  </svg>
                </div>
                <div className="flex flex-col">
                  <strong className="text-sm font-bold text-[#111118]">Charts, reports, dashboards</strong>
                  <small className="text-xs text-[#707074] mt-0.5">Analytics content ready to use</small>
                </div>
              </div>
            </div>

            {/* Section 2: For agents */}
            <div className="flex flex-col">
              <span className="flex items-center justify-center w-[120px] h-7 px-2.5 text-[11px] font-mono font-bold uppercase tracking-wider bg-[#C4B5FD] text-[#111118] rounded-t-lg">
                FOR AGENTS
              </span>
              <div className="flex flex-col justify-center min-h-[96px] p-4 bg-[#F8F8FC] border border-[#E8E8EE] rounded-b-xl rounded-tr-xl hover:bg-white hover:border-[#D0CEF2] transition-colors">
                <div className="text-[#111118] mb-1.5">
                  <svg className="w-5 h-5 text-[#61308C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                    <rect x="9" y="3" width="6" height="4" rx="2" />
                    <path d="m9 14 2 2 4-4" />
                  </svg>
                </div>
                <div className="flex flex-col">
                  <strong className="text-sm font-bold text-[#111118]">Governed data and analysis</strong>
                  <small className="text-xs text-[#707074] mt-0.5">Structured results for the next operation</small>
                </div>
              </div>
            </div>

          </div>

        </div>

      </div>
    </section>
  );
};
