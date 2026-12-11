import React, { useState } from 'react';
import { Badge } from '../ui/Badge';
import { 
  Users, 
  Bot, 
  Network, 
  KeyRound, 
  ShieldCheck, 
  Cpu, 
  ArrowRight, 
  CheckCircle2, 
  Lock, 
  Layers,
  Terminal,
  Activity
} from 'lucide-react';
import { CardanoIcon, MidnightIcon } from '../common/CryptoLogos';

export const ArchitectureSection: React.FC = () => {
  const [selectedNode, setSelectedNode] = useState<number>(2);

  const architectureNodes = [
    {
      id: 0,
      title: 'Users & Enterprise',
      label: 'INITIATOR',
      icon: Users,
      tag: 'Executive Intent',
      desc: 'Business owners set natural-language business goals, authorized budgets, and risk tolerances.',
      technicalDetails: 'Identity anchored via Enterprise SSO / WebAuthn. Intent decomposed into declarative constraints.',
    },
    {
      id: 1,
      title: 'AI Agents',
      label: 'AUTONOMOUS RUNTIME',
      icon: Bot,
      tag: 'LLM & Swarms',
      desc: 'External (OpenAI, Claude, Gemini) and custom agent runtimes execute tasks, plan steps, and request actions.',
      technicalDetails: 'Supports MCP (Model Context Protocol), A2A swarm consensus, and direct API tool-calling interfaces.',
    },
    {
      id: 2,
      title: 'SEYVIXA Gateway',
      label: 'CENTRAL INGRESS',
      icon: Network,
      tag: 'Zero-Trust Proxy',
      desc: 'Intercepts 100% of outbound agent calls, inspecting API requests before anything reaches external networks.',
      technicalDetails: 'Cryptographic payload inspection, rate limiting, and zero-knowledge identity matching.',
    },
    {
      id: 3,
      title: 'AuthorityGraph',
      label: 'DELEGATION CONTROL',
      icon: Layers,
      tag: 'DAG Hierarchy',
      desc: 'Validates multi-agent delegation trees, ensuring child agents never inherit or escalate ungranted privileges.',
      technicalDetails: 'Directed Acyclic Graph mathematical proofs enforcing non-escalation invariants.',
    },
    {
      id: 4,
      title: 'Permission Passport',
      label: 'CAPABILITY TOKEN',
      icon: MidnightIcon,
      tag: 'Midnight ZK Proofs',
      desc: 'Time-bounded, scope-restricted cryptographic tokens containing max spending caps and approval thresholds.',
      technicalDetails: 'Selective disclosure proofs verifying corporate solvency without revealing tax or banking secrets.',
    },
    {
      id: 5,
      title: 'Guardian AI Firewall',
      label: 'EXECUTION GATE',
      icon: ShieldCheck,
      tag: 'ALLOW / BLOCK / APPROVE',
      desc: 'Real-time semantic inspection against intent drift, dangerous tool invocation, and budget caps.',
      technicalDetails: 'Sub-millisecond policy engine with Human-in-the-Loop Webhook trigger for high-risk actions.',
    },
    {
      id: 6,
      title: 'Action & Cardano Escrow',
      label: 'SETTLEMENT',
      icon: CardanoIcon,
      tag: 'Proof-to-Release',
      desc: 'Executed actions are recorded in TrustReplay. Financial commitments lock funds into Cardano smart contracts.',
      technicalDetails: 'Plutus smart contracts on Cardano Preprod network with automated delivery verification.',
    },
  ];

  return (
    <section id="architecture" className="py-24 bg-[#FFFFFF] border-b border-[#E8E8EE] relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
          <Badge variant="lavender" size="sm">
            END-TO-END SPECIFICATION
          </Badge>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111118]">
            One infrastructure. <br />
            <span className="text-[#61308C]">Complete AI authority.</span>
          </h2>
          <p className="text-base text-[#707074]">
            Every agent action flows through a deterministic trust pipeline before any real-world effect occurs. Explore each layer below.
          </p>
        </div>

        {/* Technical Flow Stepper Diagram */}
        <div className="bg-[#111118] rounded-2xl border border-[#23232F] p-6 lg:p-8 text-white shadow-dark">
          
          {/* Top Visual Flow Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pb-6 border-b border-[#23232F]">
            {architectureNodes.map((node, index) => {
              const Icon = node.icon;
              const isSelected = selectedNode === node.id;

              return (
                <button
                  key={node.id}
                  onClick={() => setSelectedNode(node.id)}
                  className={`
                    relative p-3 rounded-xl border text-left transition-all duration-200 group flex flex-col justify-between
                    ${isSelected 
                      ? 'bg-[#1E1E2D] border-[#61308C] shadow-glow' 
                      : 'bg-[#161622] border-[#252538] hover:border-[#404058]'
                    }
                  `}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-mono text-[#9E9EA4]">0{index + 1}</span>
                    <Icon className={`w-4 h-4 ${isSelected ? 'text-[#9B8CFF]' : 'text-[#707074] group-hover:text-white'}`} color="currentColor" />
                  </div>
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#61308C] font-semibold">
                      {node.label}
                    </p>
                    <p className="text-xs font-bold text-white truncate mt-0.5">
                      {node.title}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Node Detail Card (Technical Deep Dive) */}
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            
            {/* Left side: Node summary */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center gap-3">
                <span className="px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold bg-[#61308C]/20 text-[#9B8CFF] border border-[#61308C]/40">
                  LAYER 0{selectedNode + 1} // {architectureNodes[selectedNode].label}
                </span>
                <span className="text-xs font-mono text-[#27976B] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#27976B] animate-pulse" />
                  Active Invariant
                </span>
              </div>

              <h3 className="text-2xl font-bold text-white">
                {architectureNodes[selectedNode].title}
              </h3>

              <p className="text-sm text-[#A0A0B0] leading-relaxed">
                {architectureNodes[selectedNode].desc}
              </p>

              {/* Technical Spec Box */}
              <div className="p-4 rounded-xl bg-[#161622] border border-[#252538] space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono text-[#9B8CFF]">
                  <Terminal className="w-3.5 h-3.5" />
                  <span>TECHNICAL IMPLEMENTATION:</span>
                </div>
                <p className="text-xs font-mono text-[#D0D0E0] leading-relaxed">
                  {architectureNodes[selectedNode].technicalDetails}
                </p>
              </div>
            </div>

            {/* Right side: Interactive Mock Terminal / Schema Inspector */}
            <div className="lg:col-span-5 bg-[#0B0B10] rounded-xl border border-[#252538] p-4 font-mono text-xs text-[#9E9EA4] space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#23232F] text-[11px]">
                <span className="text-[#9B8CFF]">seyvixa_policy_engine.rs</span>
                <span className="text-[#27976B]">● verified</span>
              </div>

              <div className="space-y-1.5 text-[11px] leading-relaxed">
                <p><span className="text-[#61308C]">struct</span> <span className="text-[#27976B]">AuthorityProof</span> {'{'}</p>
                <p className="pl-4">agent_id: <span className="text-[#F4EEFA]">"{architectureNodes[selectedNode].title.toLowerCase().replace(/\s+/g, '_')}"</span>,</p>
                <p className="pl-4">constraint_mode: <span className="text-[#D99A35]">EnforceStrict</span>,</p>
                <p className="pl-4">zero_knowledge_verifier: <span className="text-[#27976B]">"midnight_zk_snark"</span>,</p>
                <p className="pl-4">blockchain_escrow_network: <span className="text-[#9B8CFF]">"cardano_preprod"</span>,</p>
                <p className="pl-4">state: <span className="text-[#27976B]">"ALLOW_VERIFIED"</span></p>
                <p>{'}'}</p>
              </div>

              <div className="pt-2 border-t border-[#23232F] flex items-center justify-between text-[10px]">
                <span>Latency: &lt;1.8ms</span>
                <span className="text-[#27976B]">Deterministic 100%</span>
              </div>
            </div>

          </div>

        </div>

      </div>
    </section>
  );
};
