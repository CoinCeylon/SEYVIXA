import React, { useState } from 'react';
import { consoleUrl } from '../../lib/console';
import { 
  KeyRound, 
  ShieldAlert, 
  ShoppingBag, 
  Lock, 
  ArrowRight, 
  CheckCircle2, 
  XCircle, 
  Check, 
  Layers, 
  Star,
  ExternalLink,
  ShieldCheck,
  Zap
} from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Link } from 'react-router-dom';

export const FeatureSplitSection: React.FC = () => {
  return (
    <section className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28 space-y-24">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-24">
        
        {/* Split 1: Content Left (4 cols), Visual Right (8 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-4 space-y-4 text-left">
            <span className="t-eyebrow">
              EMBEDDED AUTHORITY & PASSPORTS
            </span>
            <h2 className="t-heading-lg text-[#111118]">
              Ship autonomous agent actions without losing human control. <br />
              <em className="text-[#7066D8] not-italic font-normal">Multi-agent, non-escalating, and cryptographically verified.</em>
            </h2>
            <p className="text-sm text-[#707074] leading-relaxed">
              Instead of issuing static, long-lived API keys, SEYVIXA grants ephemeral Permission Passports. Every delegated subagent operates within mathematically bounded ceilings.
            </p>
            <ul className="space-y-2 text-xs font-medium text-[#111118] pt-2">
              <li className="flex items-center gap-2">
                <Check className="w-4 h-4 text-[#27976B]" /> Prevents multi-agent privilege escalation attacks
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-4 h-4 text-[#27976B]" /> Dynamic spending caps enforced in LKR
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-4 h-4 text-[#27976B]" /> Zero-knowledge attestations powered by Midnight
              </li>
            </ul>
            <div className="pt-2">
              <a href={consoleUrl("/settlement")} className="inline-flex items-center gap-2 text-sm font-semibold text-[#7066D8] hover:text-[#584EB7]">
                <span>Explore Permission Passports</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div className="lg:col-span-8 bg-[#F8F8FC] rounded-2xl border border-[#E8E8EE] p-6 lg:p-8 shadow-card text-left">
            <div className="bg-white rounded-xl border border-[#E8E8EE] p-6 shadow-subtle space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#F0F0F5]">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="w-5 h-5 text-[#7066D8]" />
                  <span className="text-sm font-bold text-[#111118]">SEYVIXA PERMISSION PASSPORT</span>
                </div>
                <Badge variant="success" size="sm" dot>Active Valid</Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-[10px] font-mono text-[#707074] block">PASSPORT ID</span>
                  <span className="font-mono font-bold text-[#111118]">SEY-PASS-2026-9041</span>
                </div>
                <div>
                  <span className="text-[10px] font-mono text-[#707074] block">SPENDING CAP</span>
                  <span className="font-mono font-bold text-[#7066D8]">LKR 100,000</span>
                </div>
                <div>
                  <span className="text-[10px] font-mono text-[#707074] block">DUAL SIGN-OFF</span>
                  <span className="font-mono font-bold text-[#D99A35]">Above LKR 75,000</span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#F8F8FC] border border-[#E8E8EE] space-y-1.5">
                <span className="text-[10px] font-mono uppercase text-[#707074] block">Authorized Scopes</span>
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-[#E9E8FF] text-[#7066D8] font-mono text-[10px]">supplier.search</span>
                  <span className="px-2 py-0.5 rounded bg-[#E9E8FF] text-[#7066D8] font-mono text-[10px]">quote.compare</span>
                  <span className="px-2 py-0.5 rounded bg-[#E9E8FF] text-[#7066D8] font-mono text-[10px]">escrow.initiate</span>
                  <span className="px-2 py-0.5 rounded bg-[#E9E8FF] text-[#7066D8] font-mono text-[10px]">invoice.verify</span>
                </div>
              </div>

              <div className="pt-2 text-[11px] font-mono flex items-center justify-between text-[#707074]">
                <span>Midnight ZK Proof: mid_zk_0x8f4c219e...88b</span>
                <span className="text-[#27976B]">Non-Escalation Verified</span>
              </div>
            </div>
          </div>
        </div>

        {/* Split 2: Visual Left (8 cols), Content Right (4 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-8 order-2 lg:order-1 bg-[#111118] text-white rounded-2xl border border-[#23232F] p-6 lg:p-8 shadow-dark space-y-3 font-mono text-xs text-left">
            <div className="flex items-center justify-between pb-3 border-b border-[#23232F] text-[11px]">
              <span className="text-[#9E9EA4]">GUARDIAN AI FIREWALL ENGINE // PORT 443</span>
              <span className="text-[#27976B]">● Sub-2ms Latency</span>
            </div>

            <div className="p-3 rounded-xl bg-[#181824] border border-[#27976B]/40 flex items-center justify-between">
              <div>
                <span className="text-[10px] text-[#27976B] font-bold block">[ALLOW] PASS THROUGH</span>
                <span className="text-xs text-white">supplier.search("Colombo ergonomic chairs")</span>
              </div>
              <span className="text-[10px] bg-[#27976B]/20 text-[#27976B] px-2 py-0.5 rounded">Risk: 4/100</span>
            </div>

            <div className="p-3 rounded-xl bg-[#181824] border border-[#DC5656]/40 flex items-center justify-between">
              <div>
                <span className="text-[10px] text-[#DC5656] font-bold block">[BLOCK] MONEYGUARD VIOLATION</span>
                <span className="text-xs text-white">checkout.pay(amount: 150000 LKR)</span>
                <span className="text-[10px] text-[#A0A0B0] block mt-0.5">Reason: Attempted purchase exceeds authorized LKR 100,000 cap</span>
              </div>
              <span className="text-[10px] bg-[#DC5656]/20 text-[#DC5656] px-2 py-0.5 rounded">Risk: 96/100</span>
            </div>

            <div className="p-3 rounded-xl bg-[#181824] border border-[#D99A35]/40 flex items-center justify-between">
              <div>
                <span className="text-[10px] text-[#D99A35] font-bold block">[APPROVAL] HUMAN SIGN-OFF REQUIRED</span>
                <span className="text-xs text-white">escrow.lockFunds(amount: 94500 LKR)</span>
                <span className="text-[10px] text-[#A0A0B0] block mt-0.5">Threshold: Transaction exceeds dual sign-off cap (LKR 75,000)</span>
              </div>
              <span className="text-[10px] bg-[#D99A35]/20 text-[#D99A35] px-2 py-0.5 rounded">Awaiting Webhook</span>
            </div>
          </div>

          <div className="lg:col-span-4 order-1 lg:order-2 space-y-4 text-left">
            <span className="t-eyebrow">
              REAL-TIME EXECUTION FIREWALL
            </span>
            <h2 className="t-heading-lg text-[#111118]">
              Inspect every tool invocation before execution occurs. <br />
              <em className="text-[#7066D8] not-italic font-normal">Deterministic ALLOW, BLOCK, and APPROVAL gates.</em>
            </h2>
            <p className="text-sm text-[#707074] leading-relaxed">
              Autonomous agents can suffer from hallucinations, prompt injections, or unauthorized privilege drifts. Guardian AI Firewall intercepts requests in-flight, evaluating risk before any network call executes.
            </p>
            <div className="pt-2">
              <a href={consoleUrl("/trust")} className="inline-flex items-center gap-2 text-sm font-semibold text-[#7066D8] hover:text-[#584EB7]">
                <span>View Security Center</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>

        {/* Split 3: Content Left (4 cols), Visual Right (8 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-4 space-y-4 text-left">
            <span className="t-eyebrow">
              AUTONOMOUS PROCUREMENT
            </span>
            <h2 className="t-heading-lg text-[#111118]">
              Multi-vendor comparison and negotiation bounded by strict budget limits.
            </h2>
            <p className="text-sm text-[#707074] leading-relaxed">
              DealSwarm allows AI agents to scan catalogs, request quotes, and evaluate warranties across competing suppliers, without giving them the authority to disburse funds unilaterally.
            </p>
            <div className="pt-2">
              <a href={consoleUrl("/workspace")} className="inline-flex items-center gap-2 text-sm font-semibold text-[#7066D8] hover:text-[#584EB7]">
                <span>Open DealSwarm Procurement</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div className="lg:col-span-8 bg-[#F8F8FC] rounded-2xl border border-[#E8E8EE] p-6 lg:p-8 shadow-card text-left">
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-[#E8E8EE]">
                <div>
                  <h4 className="text-xs font-mono font-bold text-[#111118]">RFQ EVALUATION: 50 OFFICE CHAIRS</h4>
                  <p className="text-[11px] text-[#707074]">Authorized Budget: LKR 100,000</p>
                </div>
                <Badge variant="success" size="sm">Optimal Match Found</Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-white border border-[#7066D8] shadow-subtle space-y-2">
                  <Badge variant="lavender" size="sm">RECOMMENDED</Badge>
                  <p className="text-xs font-bold text-[#111118]">Colombo Comfort Seating</p>
                  <p className="text-lg font-extrabold font-mono text-[#27976B]">LKR 94,500</p>
                  <p className="text-[10px] text-[#707074]">3-year warranty, free Colombo delivery.</p>
                </div>

                <div className="p-4 rounded-xl bg-[#FFF8F8] border border-[#F5C2C2] space-y-2 opacity-80">
                  <Badge variant="danger" size="sm">OVER BUDGET</Badge>
                  <p className="text-xs font-bold text-[#111118]">Lanka Office Tech Ltd</p>
                  <p className="text-lg font-extrabold font-mono text-[#DC5656]">LKR 150,000</p>
                  <p className="text-[10px] text-[#DC5656]">Exceeds authorized cap by LKR 50k.</p>
                </div>

                <div className="p-4 rounded-xl bg-white border border-[#E8E8EE] space-y-2 opacity-80">
                  <Badge variant="default" size="sm">LOW SCORE</Badge>
                  <p className="text-xs font-bold text-[#111118]">Apex Wholesale</p>
                  <p className="text-lg font-extrabold font-mono text-[#111118]">LKR 88,000</p>
                  <p className="text-[10px] text-[#707074]">Restricted warranty, delivery score 82%.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
};
