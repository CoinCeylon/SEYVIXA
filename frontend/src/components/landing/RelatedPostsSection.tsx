import React from 'react';
import { consoleUrl } from '../../lib/console';
import { ArrowRight, BookOpen, FileCode2, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';

export const RelatedPostsSection: React.FC = () => {
  const posts = [
    {
      badge: 'BLOCKCHAIN SPECIFICATION',
      title: 'Deploying Cardano Plutus Smart Contracts for Autonomous Agent Escrow',
      date: 'Feb 2026',
      desc: 'How conditional delivery milestones prevent rogue AI tool invocation from draining enterprise treasury balances.',
      link: '/settlement',
    },
    {
      badge: 'ZERO-KNOWLEDGE PRIVACY',
      title: 'Midnight Compact ZK-SNARKs: Preserving Corporate Solvency Privacy',
      date: 'Feb 2026',
      desc: 'Proving enterprise purchasing authority to external suppliers without disclosing tax numbers or banking statements.',
      link: '/settlement',
    },
    {
      badge: 'MATHEMATICAL FORMULATION',
      title: 'AuthorityGraph: Preventing Multi-Agent Privilege Escalation via Directed Acyclic Graphs',
      date: 'Jan 2026',
      desc: 'Why hierarchical subagents must inherit strictly bounded capability subsets, preventing circular privilege escalations.',
      link: '/trust',
    },
  ];

  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10 text-left">
        
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#E8E8EE]">
          <div>
            <span className="t-eyebrow">RESEARCH & UPDATES</span>
            <h2 className="t-heading-lg text-[#111118] mt-1">Latest in SEYVIXA</h2>
          </div>
          <a href={consoleUrl("/workspace")} className="text-xs font-semibold text-[#301934] hover:underline flex items-center gap-1">
            <span>View all engineering publications</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {posts.map((post, idx) => (
            <Link
              key={idx}
              to={post.link}
              className="p-6 rounded-2xl bg-[#F8F8FC] border border-[#E8E8EE] hover:border-[#301934] hover:bg-white hover:shadow-card transition-all flex flex-col justify-between space-y-4 group"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[#301934] font-semibold">{post.badge}</span>
                  <span className="text-[#9E9EA4]">{post.date}</span>
                </div>
                <h3 className="text-sm font-bold text-[#111118] group-hover:text-[#301934] transition-colors leading-snug">
                  {post.title}
                </h3>
                <p className="text-xs text-[#707074] leading-relaxed">
                  {post.desc}
                </p>
              </div>

              <div className="pt-3 border-t border-[#E8E8EE] flex items-center justify-between text-xs font-semibold text-[#111118] group-hover:text-[#301934]">
                <span>Read technical paper</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </div>

      </div>
    </section>
  );
};
