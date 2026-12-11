import React, { useState } from 'react';
import { consoleUrl } from '../../lib/console';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { 
  Network, 
  KeyRound, 
  ShieldAlert, 
  EyeOff, 
  Compass, 
  ShoppingBag, 
  ShieldCheck, 
  FileCheck, 
  History, 
  Check, 
  X, 
  AlertTriangle,
  ArrowRight,
  TrendingDown,
  Layers,
  Lock
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { CardanoIcon, MidnightIcon } from '../common/CryptoLogos';

export const CoreFeatures: React.FC = () => {
  const [activeDriftTab, setActiveDriftTab] = useState<'safe' | 'drift'>('drift');

  return (
    <section id="features" className="py-24 bg-[#F8F8FC] border-b border-[#E8E8EE]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-20 space-y-3">
          <Badge variant="lavender" size="sm">
            ENTERPRISE CAPABILITIES
          </Badge>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111118]">
            Everything your AI agents need <br />
            <span className="text-[#61308C]">to operate responsibly.</span>
          </h2>
          <p className="text-base text-[#707074]">
            Nine modular trust engines engineered to govern, inspect, and verify every step of autonomous AI decision-making.
          </p>
        </div>

        <div className="space-y-16">
          
          {/* Feature 01: AuthorityGraph */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-white p-8 lg:p-10 rounded-2xl border border-[#E8E8EE] shadow-subtle">
            <div className="lg:col-span-5 space-y-4">
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase">
                FEATURE 01 // HIERARCHY
              </span>
              <h3 className="text-2xl font-bold text-[#111118]">AuthorityGraph</h3>
              <p className="text-sm text-[#707074] leading-relaxed">
                Control permissions across multiple agents and prevent unauthorized privilege escalation. Every delegated subagent operates within a strictly mathematically bounded subset of its parent agent's authority.
              </p>
              <ul className="space-y-2 text-xs text-[#111118] font-medium pt-2">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-[#27976B]" /> Prevents multi-agent privilege escalation attacks</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-[#27976B]" /> Dynamic inheritance boundaries per business task</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-[#27976B]" /> Visual DAG explorer in the real-time console</li>
              </ul>
              <div className="pt-2">
                <a href={consoleUrl("/trust")}>
                  <Button variant="secondary" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                    Open AuthorityGraph
                  </Button>
                </a>
              </div>
            </div>

            {/* Visual: Interactive permission hierarchy mock */}
            <div className="lg:col-span-7 bg-[#111118] rounded-xl p-5 border border-[#23232F] text-white space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-[#23232F] text-[11px] text-[#9E9EA4]">
                <span>AUTHORITYGRAPH TREE: DAG-0941</span>
                <span className="text-[#27976B]">NON-ESCALATING VALIDATED</span>
              </div>
              <div className="space-y-3">
                {/* Root Owner */}
                <div className="p-2.5 rounded-lg bg-[#1E1E2D] border border-[#61308C] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#61308C]" />
                    <span className="font-bold text-white">Business Owner (Root Authority)</span>
                  </div>
                  <span className="text-[10px] text-[#9B8CFF] bg-[#61308C]/20 px-2 py-0.5 rounded">All Permissions</span>
                </div>
                <div className="pl-6 border-l border-[#2D2D42] space-y-3">
                  {/* Parent Agent */}
                  <div className="p-2.5 rounded-lg bg-[#181822] border border-[#2E2E42] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#27976B]" />
                      <span className="font-semibold text-white">ProcureMaster Alpha (Parent Agent)</span>
                    </div>
                    <span className="text-[10px] text-[#27976B] font-mono">Max LKR 100,000</span>
                  </div>
                  <div className="pl-6 border-l border-[#2D2D42] space-y-2">
                    {/* Delegated Child Agent */}
                    <div className="p-2 rounded-lg bg-[#14141E] border border-[#252538] flex items-center justify-between">
                      <span className="text-[#9E9EA4]">↳ Subagent: RFQ Price Negotiator</span>
                      <span className="text-[10px] text-[#D99A35]">Read & RFQ Only (No Spend)</span>
                    </div>
                    <div className="p-2 rounded-lg bg-[#14141E] border border-[#252538] flex items-center justify-between">
                      <span className="text-[#9E9EA4]">↳ Subagent: Logistics Tracker</span>
                      <span className="text-[10px] text-[#27976B]">GPS Telemetry Only</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Feature 02: Permission Passport */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-white p-8 lg:p-10 rounded-2xl border border-[#E8E8EE] shadow-subtle">
            {/* Visual First on Desktop */}
            <div className="lg:col-span-7 order-2 lg:order-1 bg-[#F8F8FC] rounded-xl p-6 border border-[#E0DDF7] space-y-4">
              <div className="bg-white rounded-xl p-5 border border-[#E8E8EE] shadow-subtle space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-[#61308C]" />
                    <span className="text-sm font-bold text-[#111118]">SEYVIXA PERMISSION PASSPORT</span>
                  </div>
                  <Badge variant="success" size="sm">ACTIVE VALID</Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 text-xs">
                  <div>
                    <span className="text-[10px] font-mono text-[#707074]">PASSPORT ID</span>
                    <p className="font-mono font-semibold text-[#111118]">SEY-PASS-2026-9041</p>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-[#707074]">SPENDING CAP</span>
                    <p className="font-semibold text-[#61308C]">LKR 100,000</p>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-[#707074]">APPROVAL THRESHOLD</span>
                    <p className="font-semibold text-[#D99A35]">Above LKR 75,000</p>
                  </div>
                </div>
                <div className="pt-2 border-t border-[#F0F0F5] text-[11px] font-mono flex items-center justify-between text-[#707074]">
                  <span>Midnight ZK Ref: mid_zk_0x8f4c219e...88b</span>
                  <span className="text-[#27976B]">Delegation: Restricted</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 order-1 lg:order-2 space-y-4">
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase">
                FEATURE 02 // CAPABILITY
              </span>
              <h3 className="text-2xl font-bold text-[#111118]">Permission Passport</h3>
              <p className="text-sm text-[#707074] leading-relaxed">
                Grant temporary, limited and verifiable authority to AI agents. Rather than issuing persistent API keys or raw credentials, passports contain ephemeral mathematical boundaries with hard financial ceilings.
              </p>
              <div className="pt-2">
                <a href={consoleUrl("/settlement")}>
                  <Button variant="secondary" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                    Issue Permission Passports
                  </Button>
                </a>
              </div>
            </div>
          </div>

          {/* Feature 03: Guardian AI Firewall */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-white p-8 lg:p-10 rounded-2xl border border-[#E8E8EE] shadow-subtle">
            <div className="lg:col-span-5 space-y-4">
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase">
                FEATURE 03 // INTERCEPTION
              </span>
              <h3 className="text-2xl font-bold text-[#111118]">Guardian AI Firewall</h3>
              <p className="text-sm text-[#707074] leading-relaxed">
                Inspect sensitive actions before execution. Allow safe actions, block unauthorized operations immediately, and request human-in-the-loop approval when risk thresholds are exceeded.
              </p>
              <div className="pt-2">
                <a href={consoleUrl("/trust")}>
                  <Button variant="secondary" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                    View Live Firewall Console
                  </Button>
                </a>
              </div>
            </div>

            {/* Visual: ALLOW / BLOCK / APPROVAL interface */}
            <div className="lg:col-span-7 bg-[#111118] rounded-xl p-5 border border-[#23232F] text-white space-y-3 font-mono text-xs">
              <div className="p-3 rounded-lg bg-[#181824] border border-[#27976B]/40 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-[#27976B] font-bold block">STATUS: ALLOW</span>
                  <span className="text-xs text-white">supplier.search("office chairs Colombo")</span>
                </div>
                <span className="text-[10px] bg-[#27976B]/20 text-[#27976B] px-2 py-0.5 rounded">Risk: 4/100</span>
              </div>

              <div className="p-3 rounded-lg bg-[#181824] border border-[#DC5656]/40 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-[#DC5656] font-bold block">STATUS: BLOCK</span>
                  <span className="text-xs text-white">checkout.pay(amount: 150000 LKR)</span>
                  <span className="text-[10px] text-[#A0A0B0] block mt-0.5">Reason: Exceeds passport budget cap (100,000 LKR)</span>
                </div>
                <span className="text-[10px] bg-[#DC5656]/20 text-[#DC5656] px-2 py-0.5 rounded">Risk: 96/100</span>
              </div>

              <div className="p-3 rounded-lg bg-[#181824] border border-[#D99A35]/40 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-[#D99A35] font-bold block">STATUS: APPROVAL REQUIRED</span>
                  <span className="text-xs text-white">escrow.lockFunds(amount: 94500 LKR)</span>
                  <span className="text-[10px] text-[#A0A0B0] block mt-0.5">Trigger: Above human notification threshold (75,000 LKR)</span>
                </div>
                <span className="text-[10px] bg-[#D99A35]/20 text-[#D99A35] px-2 py-0.5 rounded">Awaiting Sign-off</span>
              </div>
            </div>
          </div>

          {/* Feature 04: PrivacyCapsule & Feature 05: IntentDrift AI */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Feature 04 */}
            <div className="bg-white p-8 rounded-2xl border border-[#E8E8EE] shadow-subtle space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#F4EEFA] text-[#61308C] flex items-center justify-center">
                <EyeOff className="w-5 h-5" />
              </div>
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase block">
                FEATURE 04 // PRIVACY
              </span>
              <h3 className="text-xl font-bold text-[#111118]">PrivacyCapsule</h3>
              <p className="text-xs text-[#707074] leading-relaxed">
                Protect private corporate data by sharing only the exact fields required for a particular agent task. Intercepts sensitive prompts before external LLM dispatch.
              </p>
              <div className="p-3 bg-[#F8F8FC] rounded-lg border border-[#E8E8EE] font-mono text-[11px] text-[#707074] space-y-1">
                <p className="text-[#27976B]">✓ Disclosed: Verified Merchant ID</p>
                <p className="text-[#27976B]">✓ Disclosed: Delivery Postal Code</p>
                <p className="text-[#DC5656]">✕ Redacted: Corporate Bank Details</p>
                <p className="text-[#DC5656]">✕ Redacted: Tax ID / NIC Number</p>
              </div>
            </div>

            {/* Feature 05 */}
            <div className="bg-white p-8 rounded-2xl border border-[#E8E8EE] shadow-subtle space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#F4EEFA] text-[#61308C] flex items-center justify-center">
                <Compass className="w-5 h-5" />
              </div>
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase block">
                FEATURE 05 // ANOMALY
              </span>
              <h3 className="text-xl font-bold text-[#111118]">IntentDrift AI</h3>
              <p className="text-xs text-[#707074] leading-relaxed">
                Identify suspicious changes in agent behaviour and detect actions that deviate from the user's original intent or task specification.
              </p>
              <div className="p-3 bg-[#111118] rounded-lg border border-[#23232F] font-mono text-[11px] text-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#9E9EA4]">Original Intent:</span>
                  <span className="text-[#9B8CFF]">Purchase Office Chairs</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9E9EA4]">Detected Action:</span>
                  <span className="text-[#D99A35]">Querying Internal Finance API</span>
                </div>
                <div className="text-[10px] text-[#DC5656] pt-1 border-t border-[#23232F]">
                  Drift Confidence: 82% ➔ Execution Halted
                </div>
              </div>
            </div>
          </div>

          {/* Feature 06: DealSwarm & Feature 07: MoneyGuard */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Feature 06 */}
            <div className="bg-white p-8 rounded-2xl border border-[#E8E8EE] shadow-subtle space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#F4EEFA] text-[#61308C] flex items-center justify-center">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase block">
                FEATURE 06 // PROCUREMENT
              </span>
              <h3 className="text-xl font-bold text-[#111118]">DealSwarm</h3>
              <p className="text-xs text-[#707074] leading-relaxed">
                Let AI agents research suppliers, compare multi-vendor offers and prepare procurement decisions without risking unauthorized payment dispatch.
              </p>
              <div className="p-3 bg-[#F8F8FC] rounded-lg border border-[#E8E8EE] text-xs space-y-1.5">
                <div className="flex justify-between font-semibold text-[#111118]">
                  <span>Colombo Comfort Seating</span>
                  <span className="text-[#27976B]">LKR 94,500</span>
                </div>
                <p className="text-[10px] text-[#707074]">Top recommendation: verified merchant with 3-year warranty.</p>
              </div>
            </div>

            {/* Feature 07 */}
            <div className="bg-white p-8 rounded-2xl border border-[#E8E8EE] shadow-subtle space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#F4EEFA] text-[#61308C] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase block">
                FEATURE 07 // FINANCIAL CONTROL
              </span>
              <h3 className="text-xl font-bold text-[#111118]">MoneyGuard</h3>
              <p className="text-xs text-[#707074] leading-relaxed">
                Protect business spending with real-time transaction limits, merchant verification, and automated duplicate invoice detection.
              </p>
              <div className="p-3 bg-[#F8F8FC] rounded-lg border border-[#E8E8EE] text-xs space-y-1.5 font-mono">
                <div className="flex justify-between text-[#707074]">
                  <span>Authorized Budget Cap:</span>
                  <span className="text-[#111118] font-bold">LKR 100,000</span>
                </div>
                <div className="flex justify-between text-[#707074]">
                  <span>Attempted Checkout:</span>
                  <span className="text-[#DC5656] font-bold">LKR 150,000 (BLOCKED)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Feature 08: Proof-to-Release & Feature 09: TrustReplay */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Feature 08 */}
            <div className="bg-white p-8 rounded-2xl border border-[#E8E8EE] shadow-subtle space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#0033ad] flex items-center justify-center">
                <CardanoIcon className="w-5 h-5" color="#0033ad" />
              </div>
              <span className="text-xs font-mono font-bold text-[#0033ad] tracking-widest uppercase block flex items-center gap-1.5">
                <CardanoIcon className="w-3.5 h-3.5" color="#0033ad" />
                FEATURE 08 // CARDANO ESCROW
              </span>
              <h3 className="text-xl font-bold text-[#111118]">Proof-to-Release</h3>
              <p className="text-xs text-[#707074] leading-relaxed">
                Connect agreed transaction conditions and physical or digital delivery evidence to automated smart contract escrow release on Cardano.
              </p>
              <div className="p-3 bg-[#111118] rounded-lg border border-[#23232F] text-[11px] font-mono text-white space-y-1">
                <p className="text-[#9B8CFF] flex items-center gap-1.5">
                  <MidnightIcon className="w-3 h-3 text-[#9B8CFF]" />
                  <span>Condition 1: Invoice verified via Midnight ZK [OK]</span>
                </p>
                <p className="text-[#9B8CFF]">Condition 2: Delivery GPS signed at Colombo HQ [OK]</p>
                <p className="text-[#27976B] flex items-center gap-1.5">
                  <CardanoIcon className="w-3 h-3" color="#27976B" />
                  <span>➔ Smart contract triggers payout</span>
                </p>
              </div>
            </div>

            {/* Feature 09 */}
            <div className="bg-white p-8 rounded-2xl border border-[#E8E8EE] shadow-subtle space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#F4EEFA] text-[#61308C] flex items-center justify-center">
                <History className="w-5 h-5" />
              </div>
              <span className="text-xs font-mono font-bold text-[#61308C] tracking-widest uppercase block">
                FEATURE 09 // AUDIT & REPLAY
              </span>
              <h3 className="text-xl font-bold text-[#111118]">TrustReplay</h3>
              <p className="text-xs text-[#707074] leading-relaxed">
                Review and verify the complete history of agent actions, decisions, and transactions with cryptographic non-repudiation and proof export.
              </p>
              <div className="p-3 bg-[#F8F8FC] rounded-lg border border-[#E8E8EE] text-[11px] font-mono text-[#707074] space-y-1">
                <p>10:42 AM - Action Intercepted [BLOCK]</p>
                <p>10:35 AM - Escrow Locked [CARDANO TX: 0x7e889...]</p>
                <p>09:14 AM - Scope Breach Prevented [PRIVACY CAPSULE]</p>
              </div>
            </div>
          </div>

        </div>

      </div>
    </section>
  );
};
