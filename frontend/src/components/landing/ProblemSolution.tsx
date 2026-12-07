import React from 'react';
import { AlertOctagon, CheckCircle2, ShieldX, KeyRound, EyeOff, UserCheck, History, ArrowRight } from 'lucide-react';
import { Badge } from '../ui/Badge';

export const ProblemSolution: React.FC = () => {
  const problems = [
    {
      title: 'Uncontrolled agent permissions',
      desc: 'Agents obtain broad system credentials and operate without strict operational boundaries.',
      icon: ShieldX,
    },
    {
      title: 'Unauthorized transactions',
      desc: 'Autonomous tools execute payments or commitments without real-time spending caps or dual sign-off.',
      icon: AlertOctagon,
    },
    {
      title: 'Sensitive information exposure',
      desc: 'Confidential business numbers and personal identifiable data leak into external LLM prompts.',
      icon: EyeOff,
    },
    {
      title: 'Unsafe agent delegation',
      desc: 'A primary agent creates sub-agents, inadvertently escalating privileges beyond user intent.',
      icon: KeyRound,
    },
    {
      title: 'Lack of accountability',
      desc: 'When an autonomous workflow causes damage, there is no immutable audit trail of who authorized what.',
      icon: History,
    },
  ];

  const solutions = [
    {
      title: 'Unified authority management',
      desc: 'Define fine-grained cryptographic rules that govern all agents through a single pane of glass.',
      icon: CheckCircle2,
    },
    {
      title: 'Permission-based execution',
      desc: 'Guardian Firewall inspects actions pre-execution with deterministic ALLOW, BLOCK and APPROVAL gates.',
      icon: CheckCircle2,
    },
    {
      title: 'Privacy-preserving access',
      desc: 'Midnight Zero-Knowledge proofs verify corporate credentials without exposing raw sensitive data.',
      icon: CheckCircle2,
    },
    {
      title: 'Controlled delegation',
      desc: 'AuthorityGraph dynamically constrains subagent capabilities, preventing privilege escalation.',
      icon: CheckCircle2,
    },
    {
      title: 'Verifiable action history',
      desc: 'Every decision and financial commitment is chronologically anchored to the Cardano blockchain.',
      icon: CheckCircle2,
    },
  ];

  return (
    <section className="py-20 bg-white border-b border-[#E8E8EE]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
          <Badge variant="lavender" size="sm">
            AUTONOMOUS RISK VS. GOVERNANCE
          </Badge>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111118]">
            AI is becoming autonomous. <br />
            <span className="text-[#7066D8]">Control should remain yours.</span>
          </h2>
          <p className="text-base text-[#707074]">
            As LLMs transition from chatbots to independent operators capable of spending money and managing business processes, enterprise infrastructure must evolve from simple prompts to hardened authority.
          </p>
        </div>

        {/* Two-Column Comparison */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          
          {/* Left Column: The Challenges (Red / Alert accents) */}
          <div className="p-8 rounded-2xl bg-[#FFF8F8] border border-[#F5D5D5] space-y-6">
            <div className="flex items-center gap-2 pb-4 border-b border-[#F5D5D5]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#DC5656]" />
              <h3 className="text-base font-bold font-mono uppercase tracking-wider text-[#DC5656]">
                The challenges of autonomous AI
              </h3>
            </div>

            <div className="space-y-4">
              {problems.map((p, idx) => {
                const Icon = p.icon;
                return (
                  <div key={idx} className="flex items-start gap-3.5 p-3 rounded-xl bg-white border border-[#F5D5D5]/80 shadow-xs">
                    <div className="w-8 h-8 rounded-lg bg-[#FFF0F0] text-[#DC5656] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-[#111118]">{p.title}</h4>
                      <p className="text-xs text-[#707074] mt-0.5 leading-relaxed">{p.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: SEYVIXA Solution (Clean Purple / Green accents) */}
          <div className="p-8 rounded-2xl bg-[#F8F8FC] border border-[#E0DDF7] space-y-6">
            <div className="flex items-center gap-2 pb-4 border-b border-[#E0DDF7]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#7066D8]" />
              <h3 className="text-base font-bold font-mono uppercase tracking-wider text-[#7066D8]">
                How SEYVIXA addresses them
              </h3>
            </div>

            <div className="space-y-4">
              {solutions.map((s, idx) => {
                const Icon = s.icon;
                return (
                  <div key={idx} className="flex items-start gap-3.5 p-3 rounded-xl bg-white border border-[#E8E8EE] shadow-xs hover:border-[#7066D8] transition-colors">
                    <div className="w-8 h-8 rounded-lg bg-[#E9E8FF] text-[#7066D8] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-[#111118]">{s.title}</h4>
                      <p className="text-xs text-[#707074] mt-0.5 leading-relaxed">{s.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>

      </div>
    </section>
  );
};
