import React from 'react';
import { consoleUrl } from '../../lib/console';
import { Lock, ShieldCheck, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CardanoIcon, MidnightIcon } from '../common/CryptoLogos';

export const BlockchainSection: React.FC = () => {
  return (
    <section id="blockchain" className="w-full bg-[#FFFFFF] border-b border-[#E8E8EE] py-20 lg:py-28 text-center">
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        
        {/* Section Heading matching Cube.dev exact typography */}
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="text-[12px] font-mono uppercase text-[#707074] tracking-[0.1em] font-medium">
            DECENTRALIZED ARCHITECTURE
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            Privacy and financial trust, built into the foundation.
          </h2>
          <p className="text-[17px] text-[#55555C] leading-[1.55] max-w-2xl mx-auto">
            Combining Cardano's determinism for financial escrow with Midnight's zero-knowledge proofs for data privacy. No private business data is ever exposed publicly on-chain.
          </p>
        </div>

        {/* Two Large Side-by-Side Cards (Matching Cube.dev CardGrid style) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch text-left pt-2">
          
          {/* CARD 1: CARDANO (Financial Escrow Layer) */}
          <div className="rounded-[28px] bg-[#FFFFFF] border border-[#E8E8EE] p-8 sm:p-10 shadow-card flex flex-col justify-between space-y-8 hover:border-[#D0CEF2] transition-colors">
            <div className="space-y-6">
              
              {/* Header Row */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#F0F5FF] border border-[#D0E2FF] flex items-center justify-center shadow-xs">
                    <CardanoIcon className="w-6 h-6" color="#0033ad" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold tracking-tight text-[#111118]">CARDANO</h3>
                    <p className="text-xs font-mono text-[#707074] font-medium">Financial Trust Layer</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F1F5F9] text-[#111118] border border-[#E2E8F0]">
                  PLUTUS SMART CONTRACTS
                </span>
              </div>

              {/* Description */}
              <p className="text-sm text-[#55555C] leading-relaxed">
                Autonomous AI agents cannot be given direct access to corporate bank accounts without guardrails. Cardano smart contracts act as programmatic escrow, locking funds conditionally until real-world delivery milestones are verified.
              </p>

              {/* Core Capabilities */}
              <ul className="space-y-3 pt-2">
                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#111118]">Smart Contract Escrow</h4>
                    <p className="text-xs text-[#707074] leading-relaxed mt-0.5">
                      Funds are held securely in non-custodial script addresses, inaccessible by rogue agents.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#111118]">Conditional Payment Release</h4>
                    <p className="text-xs text-[#707074] leading-relaxed mt-0.5">
                      Automated release only occurs when Proof-to-Release cryptographic receipts match contract terms.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#111118]">Immutable Transaction Records</h4>
                    <p className="text-xs text-[#707074] leading-relaxed mt-0.5">
                      Every authorized settlement creates a tamper-proof audit trail on the Cardano Preprod ledger.
                    </p>
                  </div>
                </li>
              </ul>

            </div>

            {/* Footer Action */}
            <div className="pt-5 border-t border-[#E8E8EE] flex items-center justify-between">
              <span className="text-xs font-mono text-[#707074] flex items-center gap-1.5">
                <CardanoIcon className="w-3.5 h-3.5" color="#0033ad" />
                <span>Cardano Preprod Testnet Integrated</span>
              </span>
              <a 
                href={consoleUrl("/settlement")}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#301934] transition-colors"
              >
                <span>Explore Escrow</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* CARD 2: MIDNIGHT (Zero-Knowledge Privacy Layer) */}
          <div className="rounded-[28px] bg-[#FFFFFF] border border-[#E8E8EE] p-8 sm:p-10 shadow-card flex flex-col justify-between space-y-8 hover:border-[#D0CEF2] transition-colors">
            <div className="space-y-6">
              
              {/* Header Row */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#F8F8FC] border border-[#E8E8EE] flex items-center justify-center shadow-xs">
                    <MidnightIcon className="w-6 h-6 text-[#111118]" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold tracking-tight text-[#111118]">MIDNIGHT</h3>
                    <p className="text-xs font-mono text-[#707074] font-medium">Privacy Trust Layer</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F1F5F9] text-[#111118] border border-[#E2E8F0]">
                  ZERO-KNOWLEDGE PROOFS
                </span>
              </div>

              {/* Description */}
              <p className="text-sm text-[#55555C] leading-relaxed">
                Enterprises cannot risk leaking sensitive tax identification, owner bank balances, or proprietary supplier pricing. Midnight allows agents to prove eligibility and business authority without revealing underlying data.
              </p>

              {/* Core Capabilities */}
              <ul className="space-y-3 pt-2">
                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#111118]">Private Identity Verification</h4>
                    <p className="text-xs text-[#707074] leading-relaxed mt-0.5">
                      Agents verify corporate solvency and registration without disclosing private financial statements.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#111118]">Selective Disclosure</h4>
                    <p className="text-xs text-[#707074] leading-relaxed mt-0.5">
                      Specify exact parameters that can be verified while keeping personal identification cryptographically shielded.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#111118]">Compact ZK SNARKs</h4>
                    <p className="text-xs text-[#707074] leading-relaxed mt-0.5">
                      Fast, mathematical attestations validated within milliseconds by the Guardian AI Firewall.
                    </p>
                  </div>
                </li>
              </ul>

            </div>

            {/* Footer Action */}
            <div className="pt-5 border-t border-[#E8E8EE] flex items-center justify-between">
              <span className="text-xs font-mono text-[#707074] flex items-center gap-1.5">
                <MidnightIcon className="w-3.5 h-3.5 text-[#111118]" />
                <span>Midnight ZK Protocol Engine</span>
              </span>
              <a 
                href={consoleUrl("/settlement")}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111118] hover:text-[#301934] transition-colors"
              >
                <span>Explore Privacy Center</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

        </div>

      </div>
    </section>
  );
};
