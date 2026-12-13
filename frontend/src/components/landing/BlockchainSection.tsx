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
            TESTNET PROTOTYPE
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-[-0.03em] text-[#111118] leading-[1.15]">
            Private supplier checks. Payment held until you accept.
          </h2>
          <p className="text-[17px] text-[#55555C] leading-[1.55] max-w-2xl mx-auto">
            Midnight proves a supplier is eligible without exposing private credentials. A Cardano testnet escrow holds test ADA until the buyer accepts. Test networks only, no real money. Personal and confidential business data is not put on-chain.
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
                    <p className="text-sm text-[#707074] font-medium">Holds the payment</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F1F5F9] text-[#111118] border border-[#E2E8F0]">
                  TESTNET ESCROW
                </span>
              </div>

              {/* Description */}
              <p className="text-[15px] text-[#3F3F46] leading-relaxed">
                Agents never hold the money. A Cardano smart contract holds test ADA for the purchase you approved, then releases it when you accept, or refunds it. It is a buyer-controlled prototype, not a neutral escrow.
              </p>

              {/* Core Capabilities */}
              <ul className="space-y-4 pt-2">
                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#111118]">Agents have no key</h4>
                    <p className="text-[13px] text-[#55555C] leading-relaxed mt-0.5">
                      Test ADA sits at a contract address that only your approved action can move.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#111118]">Tied to what you approved</h4>
                    <p className="text-[13px] text-[#55555C] leading-relaxed mt-0.5">
                      The escrow records the exact purchase you signed.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#111118]">Checkable on the ledger</h4>
                    <p className="text-[13px] text-[#55555C] leading-relaxed mt-0.5">
                      Lock and release are public testnet transactions. A signed receipt records the result.
                    </p>
                  </div>
                </li>
              </ul>

            </div>

            {/* Footer Action */}
            <div className="pt-5 border-t border-[#E8E8EE] flex items-center justify-between">
              <span className="text-xs text-[#707074] flex items-center gap-2">
                <CardanoIcon className="w-3.5 h-3.5" color="#0033ad" />
                <span>Test ADA only, no monetary value</span>
              </span>
              <a 
                href={consoleUrl("/settlement")}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-bold text-[#111118] hover:text-[#61308C] transition-colors"
              >
                <span>Open escrow</span>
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
                    <p className="text-sm text-[#707074] font-medium">Keeps supplier data private</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F1F5F9] text-[#111118] border border-[#E2E8F0]">
                  PRIVATE PROOF
                </span>
              </div>

              {/* Description */}
              <p className="text-[15px] text-[#3F3F46] leading-relaxed">
                A supplier can prove it is eligible without handing over its paperwork. You see the result, not the credential. The app labels which parts are live and which are simulated.
              </p>

              {/* Core Capabilities */}
              <ul className="space-y-4 pt-2">
                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#111118]">Result only</h4>
                    <p className="text-[13px] text-[#55555C] leading-relaxed mt-0.5">
                      The check learns eligible or not, nothing more.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#111118]">Tied to one supplier</h4>
                    <p className="text-[13px] text-[#55555C] leading-relaxed mt-0.5">
                      A proof only counts for the supplier you asked about.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#111118] text-white flex items-center justify-center text-[10px] shrink-0 mt-0.5">
                    ✓
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#111118]">Checked before escrow</h4>
                    <p className="text-[13px] text-[#55555C] leading-relaxed mt-0.5">
                      The gateway verifies it before any escrow is prepared.
                    </p>
                  </div>
                </li>
              </ul>

            </div>

            {/* Footer Action */}
            <div className="pt-5 border-t border-[#E8E8EE] flex items-center justify-between">
              <span className="text-xs text-[#707074] flex items-center gap-2">
                <MidnightIcon className="w-3.5 h-3.5 text-[#111118]" />
                <span>Midnight proof, labelled by level</span>
              </span>
              <a 
                href={consoleUrl("/settlement")}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-bold text-[#111118] hover:text-[#61308C] transition-colors"
              >
                <span>See privacy panel</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

        </div>

      </div>
    </section>
  );
};
