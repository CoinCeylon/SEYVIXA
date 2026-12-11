import React from 'react';
import { 
  Bot, 
  Activity, 
  ShieldCheck,
  Network,
  Users,
  KeyRound,
  SlidersHorizontal
} from 'lucide-react';
import { 
  OpenAIIcon, 
  ClaudeIcon, 
  GeminiIcon, 
  DeepSeekIcon, 
  MistralIcon, 
  MetaIcon, 
  OllamaIcon, 
  GroqIcon, 
  AWSIcon,
  CardanoIcon, 
  MidnightIcon,
  SeyvixaSymbol
} from '../common/BrandLogos';

export const UseCaseSimulation: React.FC = () => {
  return (
    <section id="usecase" className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28 text-center text-[#111118] relative">
      
      {/* High-tech animated SVG pulse keyframes */}
      <style>{`
        @keyframes portkey-wire-pulse-light {
          0% { stroke-dashoffset: 280; }
          100% { stroke-dashoffset: 0; }
        }
        @keyframes portkey-radar-sweep-light {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes portkey-ripple-light {
          0% { transform: scale(0.7); opacity: 0.8; }
          50% { opacity: 0.2; }
          100% { transform: scale(1.4); opacity: 0; }
        }
        .wire-anim-light-cyan {
          stroke-dasharray: 50 180;
          animation: portkey-wire-pulse-light 2.2s linear infinite;
        }
        .wire-anim-light-red {
          stroke-dasharray: 50 180;
          animation: portkey-wire-pulse-light 1.4s linear infinite;
        }
        .radar-sweep-light {
          animation: portkey-radar-sweep-light 4.5s linear infinite;
        }
        .radar-ripple-light {
          animation: portkey-ripple-light 2.5s ease-out infinite;
        }
      `}</style>

      {/* Clean Full Width Container with No Artificial Outer Boxes */}
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        
        {/* Section Heading */}
        <div className="max-w-3xl mx-auto space-y-4">
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            Give an AI agent a task. <br />
            Keep authority in your hands.
          </h2>
          <p className="text-[17px] text-[#55555C] leading-[1.55] max-w-2xl mx-auto">
            See how SEYVIXA intercepts, inspects, and cryptographically governs autonomous agent tool calls before executing model inference or financial settlement.
          </p>
        </div>

        {/* ============================================================ */}
        {/* DIRECT 3-COLUMN AGENTIC AI GATEWAY ARCHITECTURE */}
        {/* (No enclosing outer container or outer border) */}
        {/* ============================================================ */}
        <div className="w-full overflow-x-auto pb-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden relative z-10">
          <div className="min-w-[1040px] max-w-[1160px] mx-auto flex items-center justify-center gap-0 py-4">
            
            {/* ---------------------------------------------------- */}
            {/* CARD 1: Autonomous AI Agent */}
            {/* ---------------------------------------------------- */}
            <div className="w-[270px] h-[450px] shrink-0 bg-white border border-[#E2E8F0] rounded-[24px] p-5 shadow-lg shadow-slate-200/50 flex flex-col justify-between relative group select-none text-left">
              
              {/* Card Title */}
              <div className="text-center">
                <h4 className="text-xs font-bold text-[#111118] tracking-wide flex items-center justify-center gap-1.5">
                  <Bot className="w-4 h-4 text-[#301934]" />
                  <span>Autonomous AI Agent</span>
                </h4>
                <span className="text-[10px] font-mono text-[#64748B]">ProcureMaster Runtime</span>
              </div>

              {/* Central Agent Activity Card */}
              <div className="relative rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 flex flex-col items-center justify-center overflow-hidden">
                {/* Agent Icon */}
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#0284C7] to-[#301934] flex items-center justify-center text-white shadow-md shadow-[#0284C7]/20 relative z-10 group-hover:scale-105 transition-transform mb-3">
                  <Bot className="w-7 h-7 text-white" />
                </div>

                <span className="text-xs font-bold text-[#111118] tracking-tight">
                  ProcureMaster Alpha
                </span>
                <span className="text-[10px] font-mono text-[#64748B] mt-0.5">
                  Task: Procure 50 Office Chairs
                </span>

                {/* Simulated Tool Call Payload */}
                <div className="mt-3 w-full bg-white rounded-lg p-2 border border-[#E2E8F0] text-[10px] font-mono text-[#475569] space-y-1">
                  <div className="flex items-center justify-between text-[#301934] font-bold">
                    <span>tools.purchase_rfq()</span>
                    <span className="text-[9px] bg-[#EEF2FF] px-1 rounded">POST</span>
                  </div>
                  <div className="truncate text-[#64748B]">vendor: "Colombo Comfort"</div>
                  <div className="truncate text-[#64748B]">
                    authorized_cap: <span className="text-[#059669] font-bold">100,000</span>
                  </div>
                </div>
              </div>

              {/* Bottom Target & Spend Indicators */}
              <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
                <div className="p-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-center">
                  <span className="text-[#64748B] block">Target</span>
                  <span className="text-[#111118] font-semibold truncate block">Colombo LKR</span>
                </div>
                <div className="p-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-center">
                  <span className="text-[#64748B] block">Attempted</span>
                  <span className="text-[#059669] font-bold block">
                    LKR 94.5k
                  </span>
                </div>
              </div>

              {/* Protruding Connection Ports on Right Edge */}
              <div className="absolute -right-1.5 top-[140px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0284C7] shadow-sm shadow-[#0284C7]" />
              <div className="absolute -right-1.5 top-[300px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0284C7] shadow-sm shadow-[#0284C7]" />
            </div>

            {/* ---------------------------------------------------- */}
            {/* CONNECTOR 1: Left Card to Center Gateway */}
            {/* ---------------------------------------------------- */}
            <div className="w-[110px] h-[450px] shrink-0 relative flex items-center justify-center pointer-events-none">
              <svg viewBox="0 0 110 450" className="w-[110px] h-[450px] overflow-visible">
                <defs>
                  <linearGradient id="wire-light-cyan-1" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#0284C7" stopOpacity="0" />
                    <stop offset="50%" stopColor="#0284C7" stopOpacity="1" />
                    <stop offset="100%" stopColor="#301934" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="wire-light-red-1" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#DC2626" stopOpacity="0" />
                    <stop offset="50%" stopColor="#EF4444" stopOpacity="1" />
                    <stop offset="100%" stopColor="#DC2626" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Upper wire (from y=140 to y=100) */}
                <path 
                  d="M 0 140 H 35 C 55 140, 55 100, 75 100 H 110" 
                  fill="none" 
                  stroke="#CBD5E1" 
                  strokeWidth="1.5" 
                />
                <path 
                  d="M 0 140 H 35 C 55 140, 55 100, 75 100 H 110" 
                  fill="none" 
                  stroke="url(#wire-light-cyan-1)" 
                  strokeWidth="3" 
                  className="wire-anim-light-cyan"
                />

                {/* Lower wire (from y=300 to y=260) */}
                <path 
                  d="M 0 300 H 35 C 55 300, 55 260, 75 260 H 110" 
                  fill="none" 
                  stroke="#CBD5E1" 
                  strokeWidth="1.5" 
                />
                <path 
                  d="M 0 300 H 35 C 55 300, 55 260, 75 260 H 110" 
                  fill="none" 
                  stroke="url(#wire-light-cyan-1)" 
                  strokeWidth="3" 
                  className="wire-anim-light-cyan"
                />
              </svg>
            </div>

            {/* ---------------------------------------------------- */}
            {/* CARD 2: SEYVIXA Sovereign Trust Gateway */}
            {/* ---------------------------------------------------- */}
            <div className="w-[340px] h-[450px] shrink-0 bg-white border border-[#E2E8F0] rounded-[24px] p-5 shadow-xl shadow-slate-200/70 flex flex-col justify-between relative group select-none text-left">
              
              {/* Protruding Connection Ports on Left Edge */}
              <div className="absolute -left-1.5 top-[100px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0284C7] shadow-sm shadow-[#0284C7]" />
              <div className="absolute -left-1.5 top-[260px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0284C7] shadow-sm shadow-[#0284C7]" />

              {/* Card Title & SEYVIXA Official Logo */}
              <div className="flex flex-col items-center justify-center text-center pb-1">
                <div className="w-8 h-8 rounded-xl bg-[#111118] p-1.5 flex items-center justify-center shadow-sm shadow-[#301934]/20 mb-1.5 hover:scale-105 transition-transform">
                  <SeyvixaSymbol className="w-full h-full" />
                </div>
                <h4 className="text-xs font-bold text-[#111118] tracking-wide font-mono">
                  SEYVIXA Sovereign Trust Gateway
                </h4>
                <span className="text-[10px] font-mono font-semibold text-[#0284C7]">
                  Universal Agentic Security & Control
                </span>
              </div>

              {/* 2x3 Grid of 6 Distinct Color-Coded Engine Badges with Official Brand Vectors */}
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                
                {/* 1. OBSERVABILITY */}
                <div className="p-2.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex flex-col justify-between hover:border-[#D97706] transition-colors cursor-default shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase">OBSERVABILITY</span>
                    <Network className="w-3.5 h-3.5 text-[#D97706]" />
                  </div>
                  <span className="text-[10px] font-mono text-[#D97706] mt-0.5">AuthorityGraph DAG</span>
                </div>

                {/* 2. GOVERNANCE */}
                <div className="p-2.5 rounded-xl bg-[#FAF5FF] border border-[#E9D5FF] text-[#7E22CE] flex flex-col justify-between hover:border-[#A855F7] transition-colors cursor-default shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase">GOVERNANCE</span>
                    <Users className="w-3.5 h-3.5 text-[#9333EA]" />
                  </div>
                  <span className="text-[10px] font-mono text-[#9333EA] mt-0.5">Owner Dual Sign-Off</span>
                </div>

                {/* 3. FIREWALL INTERCEPTION */}
                <div className="p-2.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] flex flex-col justify-between hover:border-[#10B981] transition-colors cursor-default shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase">FIREWALL</span>
                    <ShieldCheck className="w-3.5 h-3.5 text-[#059669]" />
                  </div>
                  <span className="text-[10px] font-mono text-[#059669] mt-0.5">Guardian AI Gate</span>
                </div>

                {/* 4. IDENTITY & DELEGATION */}
                <div className="p-2.5 rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] text-[#0369A1] flex flex-col justify-between hover:border-[#0284C7] transition-colors cursor-default shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase">PASSPORT</span>
                    <KeyRound className="w-3.5 h-3.5 text-[#0284C7]" />
                  </div>
                  <span className="text-[10px] font-mono text-[#0284C7] mt-0.5">Permission Token</span>
                </div>

                {/* 5. GUARDRAILS */}
                <div className="p-2.5 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C] flex flex-col justify-between hover:border-[#F43F5E] transition-colors cursor-default shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase">GUARDRAILS</span>
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#E11D48]" />
                  </div>
                  <span className="text-[10px] font-mono text-[#E11D48] mt-0.5">MoneyGuard Limit</span>
                </div>

                {/* 6. SETTLEMENT with Official Cardano & Midnight Logos */}
                <div className="p-2.5 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#4338CA] flex flex-col justify-between hover:border-[#6366F1] transition-colors cursor-default shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase">SETTLEMENT</span>
                    <div className="flex items-center gap-1.5">
                      <CardanoIcon className="w-3.5 h-3.5" color="#0033ad" />
                      <MidnightIcon className="w-3.5 h-3.5" color="#301934" />
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-[#4F46E5] mt-0.5">Cardano & Midnight</span>
                </div>

              </div>

              {/* Radar & Verification Chamber with SEYVIXA Official Logo Core */}
              <div className="h-[120px] rounded-2xl bg-gradient-to-b from-[#F8FAFC] to-[#F1F5F9] border border-[#E2E8F0] p-3 flex flex-col items-center justify-center relative overflow-hidden text-center">
                <div className="w-16 h-16 relative flex items-center justify-center my-0.5">
                  <div className="absolute inset-0 rounded-full border border-[#0284C7]/20 radar-ripple-light" />
                  <div className="w-12 h-12 rounded-full border border-[#0284C7]/30 flex items-center justify-center relative">
                    {/* Rotating Crosshair Sweep */}
                    <div className="absolute inset-0 rounded-full border-t-2 border-r-2 border-[#0284C7] radar-sweep-light" />
                  </div>
                  <div className="w-6 h-6 rounded-lg bg-[#111118] p-1 flex items-center justify-center shadow-xs relative z-10">
                    <SeyvixaSymbol className="w-full h-full" />
                  </div>
                </div>

                <span className="text-[10px] font-mono font-bold tracking-wider mt-1 text-[#059669] flex items-center gap-1 justify-center">
                  <ShieldCheck className="w-3 h-3 text-[#059669]" />
                  <span>100% INVARIANTS ENFORCED</span>
                </span>
              </div>

              {/* Protruding Connection Ports on Right Edge */}
              <div className="absolute -right-1.5 top-[140px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#301934] shadow-sm shadow-[#301934]" />
              <div className="absolute -right-1.5 top-[300px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#301934] shadow-sm shadow-[#301934]" />
            </div>

            {/* ---------------------------------------------------- */}
            {/* CONNECTOR 2: Center Gateway to Right Cards */}
            {/* ---------------------------------------------------- */}
            <div className="w-[110px] h-[450px] shrink-0 relative flex items-center justify-center pointer-events-none">
              <svg viewBox="0 0 110 450" className="w-[110px] h-[450px] overflow-visible">
                <defs>
                  <linearGradient id="wire-light-cyan-2" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#301934" stopOpacity="0" />
                    <stop offset="50%" stopColor="#0284C7" stopOpacity="1" />
                    <stop offset="100%" stopColor="#301934" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Upper wire (from y=140 to y=110) */}
                <path 
                  d="M 0 140 H 35 C 55 140, 55 110, 75 110 H 110" 
                  fill="none" 
                  stroke="#CBD5E1" 
                  strokeWidth="1.5" 
                />
                <path 
                  d="M 0 140 H 35 C 55 140, 55 110, 75 110 H 110" 
                  fill="none" 
                  stroke="url(#wire-light-cyan-2)" 
                  strokeWidth="3" 
                  className="wire-anim-light-cyan"
                />

                {/* Lower wire (from y=300 to y=350) */}
                <path 
                  d="M 0 300 H 35 C 55 300, 55 350, 75 350 H 110" 
                  fill="none" 
                  stroke="#CBD5E1" 
                  strokeWidth="1.5" 
                />
                <path 
                  d="M 0 300 H 35 C 55 300, 55 350, 75 350 H 110" 
                  fill="none" 
                  stroke="url(#wire-light-cyan-2)" 
                  strokeWidth="3" 
                  className="wire-anim-light-cyan"
                />
              </svg>
            </div>

            {/* ---------------------------------------------------- */}
            {/* CARD 3: 1600+ Models & Cryptographic Settlement */}
            {/* ---------------------------------------------------- */}
            <div className="w-[270px] h-[450px] shrink-0 flex flex-col justify-between select-none text-left">
              
              {/* Top Card: 1600+ Foundation Models Grid */}
              <div className="bg-white border border-[#E2E8F0] rounded-[24px] p-4 h-[295px] flex flex-col justify-between relative shadow-lg shadow-slate-200/50">
                
                {/* Protruding Connection Port on Left Edge */}
                <div className="absolute -left-1.5 top-[110px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#301934] shadow-sm shadow-[#301934]" />

                <div className="text-center">
                  <h4 className="text-xs font-bold text-[#111118] tracking-wide">
                    1600+ Foundation Models
                  </h4>
                  <span className="text-[10px] font-mono text-[#64748B]">Governed Multi-Model Routing</span>
                </div>

                {/* 3x3 Provider Tiles with Official Vector Logos */}
                <div className="grid grid-cols-3 gap-2 py-1">
                  
                  {/* OpenAI */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#10A37F] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="OpenAI (GPT-4o)"
                  >
                    <OpenAIIcon className="w-5 h-5 text-[#10A37F] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">OpenAI</span>
                  </div>

                  {/* Anthropic Claude */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#D97706] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="Anthropic (Claude 3.5)"
                  >
                    <ClaudeIcon className="w-5 h-5 text-[#D97706] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Claude</span>
                  </div>

                  {/* DeepSeek */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#4D6BFE] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="DeepSeek (R1)"
                  >
                    <DeepSeekIcon className="w-5 h-5 text-[#4D6BFE] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">DeepSeek</span>
                  </div>

                  {/* Google Gemini */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#0284C7] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="Google Gemini (2.5)"
                  >
                    <GeminiIcon className="w-5 h-5 text-[#0284C7] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Gemini</span>
                  </div>

                  {/* Mistral AI */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#FF7000] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="Mistral AI (Large)"
                  >
                    <MistralIcon className="w-5 h-5 text-[#FF7000] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Mistral</span>
                  </div>

                  {/* Groq LPU */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#EAB308] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="Groq (LPU)"
                  >
                    <GroqIcon className="w-5 h-5 text-[#CA8A04] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Groq</span>
                  </div>

                  {/* AWS Bedrock */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#FF9900] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="AWS Bedrock"
                  >
                    <AWSIcon className="w-5 h-5 text-[#D97706] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Bedrock</span>
                  </div>

                  {/* Meta Llama */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#0081FB] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="Meta (Llama 3.3)"
                  >
                    <MetaIcon className="w-5 h-5 text-[#0081FB] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Llama</span>
                  </div>

                  {/* Ollama Local */}
                  <div 
                    className="h-14 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col items-center justify-center p-2 hover:border-[#10B981] hover:bg-white hover:shadow-sm transition-all cursor-default group"
                    title="Ollama (Local)"
                  >
                    <OllamaIcon className="w-5 h-5 text-[#059669] group-hover:scale-110 transition-transform" />
                    <span className="text-[9px] font-mono text-[#64748B] mt-1 group-hover:text-[#111118] transition-colors">Ollama</span>
                  </div>

                </div>
              </div>

              {/* Bottom Card: Cryptographic Settlement */}
              <div className="bg-white border border-[#E2E8F0] rounded-[24px] p-3 h-[140px] flex flex-col justify-between relative shadow-lg shadow-slate-200/50 space-y-1.5">
                
                {/* Protruding Connection Port on Left Edge */}
                <div className="absolute -left-1.5 top-[30px] -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#301934] shadow-sm shadow-[#301934]" />

                {/* Cardano Escrow Pill with Official Logo */}
                <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#0033ad] hover:bg-white flex items-center justify-between text-left transition-all shadow-2xs">
                  <div className="flex items-center gap-2">
                    <CardanoIcon className="w-4 h-4 shrink-0" color="#0033ad" />
                    <div>
                      <span className="text-[11px] font-bold text-[#111118] block">Cardano Escrow</span>
                      <span className="text-[9px] font-mono text-[#64748B] block">Plutus Script CAR-ESCROW</span>
                    </div>
                  </div>
                  <span className="text-[9px] font-mono text-[#059669] font-bold">
                    25 ADA
                  </span>
                </div>

                {/* Midnight ZK Pill with Official Logo */}
                <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#301934] hover:bg-white flex items-center justify-between text-left transition-all shadow-2xs">
                  <div className="flex items-center gap-2">
                    <MidnightIcon className="w-4 h-4 shrink-0 text-[#301934]" />
                    <div>
                      <span className="text-[11px] font-bold text-[#111118] block">Midnight ZK Proof</span>
                      <span className="text-[9px] font-mono text-[#64748B] block">Compact SNARK Circuit</span>
                    </div>
                  </div>
                  <span className="text-[9px] font-mono text-[#301934] font-bold">
                    VALID
                  </span>
                </div>

              </div>

            </div>

          </div>
        </div>

      </div>
    </section>
  );
};
