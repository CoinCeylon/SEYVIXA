import React from 'react';
import {
  Activity,
  Check,
  Database,
  Globe,
  Languages,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '../ui/Badge';

interface AiCapabilityCard {
  readonly id: string;
  readonly index: string;
  readonly name: string;
  readonly subtitle: string;
  readonly screenLabel: string;
  readonly description: string;
  readonly highlights: ReadonlyArray<string>;
  readonly icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const AI_CAPABILITIES: ReadonlyArray<AiCapabilityCard> = [
  {
    id: 'trustrag',
    index: '01',
    name: 'TrustRAG',
    subtitle: 'Reads only what the agent may see',
    screenLabel: 'Workspace',
    description:
      'Finds supplier and quotation facts for the agent, but only through the gateway. The agent never touches your files directly.',
    highlights: [
      'Confidential files like payroll are blocked',
      'Prices must match a stored quotation',
    ],
    icon: Database,
  },
  {
    id: 'intentguard',
    index: '02',
    name: 'IntentGuard',
    subtitle: 'Understands your request',
    screenLabel: 'Workspace',
    description:
      'Turns what you ask for, in English, Tamil or Sinhala, into clear purchase limits. Nothing is approved until you confirm.',
    highlights: [
      'English, Tamil and Sinhala',
      'Exact LKR amounts, no rounding errors',
    ],
    icon: Languages,
  },
  {
    id: 'trustarena',
    index: '03',
    name: 'TrustArena',
    subtitle: 'Tries to break the gateway',
    screenLabel: 'Trust Centre',
    description:
      'Runs attack tests against the gateway and shows how many it blocked. Live checks and simulated baselines are labelled separately.',
    highlights: [
      'Shows blocked attacks, not promises',
      'Live results kept apart from simulated ones',
    ],
    icon: ShieldAlert,
  },
  {
    id: 'sourcex',
    index: '04',
    name: 'SourceX',
    subtitle: 'Finds real suppliers',
    screenLabel: 'Workspace',
    description:
      'Searches for Sri Lankan suppliers through the gateway and sorts what each supplier claims from what is confirmed.',
    highlights: [
      'Your private budget is never sent to search',
      'Supplier text is treated as data, not instructions',
    ],
    icon: Globe,
  },
  {
    id: 'actiontwin',
    index: '05',
    name: 'ActionTwin',
    subtitle: 'Previews before you sign',
    screenLabel: 'Trust Centre',
    description:
      'Shows what a purchase would do to your budget and escrow before you approve it. The preview changes nothing.',
    highlights: [
      'Read-only, no records are written',
      'Explanations in English, Tamil and Sinhala',
    ],
    icon: Activity,
  },
  {
    id: 'quoteshield',
    index: '06',
    name: 'QuoteShield',
    subtitle: 'Checks every quotation',
    screenLabel: 'All screens',
    description:
      'Verifies that a supplier quotation is signed and unchanged, and flags tampering or prices that look wrong.',
    highlights: [
      'Signed quotes only, with revision history',
      'Flags injected text and price tampering',
    ],
    icon: ShieldCheck,
  },
];

export const AiCapabilitiesSection: React.FC = () => {
  return (
    <section
      id="ai-capabilities"
      aria-labelledby="ai-capabilities-heading"
      className="py-24 bg-[#F8F8FC] border-b border-[#E8E8EE]"
    >
      <div className="max-w-[1296px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16 space-y-4">
          <h2
            id="ai-capabilities-heading"
            className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111118]"
          >
            Six specialized AI capabilities.{' '}
            <span className="text-[#61308C]">Zero AI financial authority.</span>
          </h2>
          <p className="text-lg text-[#55555C] leading-relaxed">
            AI helps find, check and explain. It never decides. The gateway enforces your limits, and nothing is paid without your approval.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {AI_CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <article
                key={cap.id}
                className="group flex flex-col rounded-2xl border border-[#E8E8EE] bg-white p-8 shadow-subtle transition-all hover:border-[#C7C2F5] hover:shadow-md"
              >
                <div className="flex flex-1 flex-col gap-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#E0DDF7] bg-[#F4F3FF] text-[#61308C]">
                      <Icon className="h-5 w-5" aria-hidden={true} />
                    </div>
                    <div className="flex items-center">
                      <span className="rounded-full border border-[#E8E8EE] bg-[#F8F8FC] px-3 py-1 text-xs font-medium text-[#52525B]">
                        {cap.screenLabel}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-2xl font-bold tracking-tight text-[#111118]">{cap.name}</h3>
                    <p className="mt-1 text-base font-semibold text-[#61308C]">
                      {cap.subtitle}
                    </p>
                  </div>

                  <p className="text-base text-[#3F3F46] leading-relaxed">
                    {cap.description}
                  </p>
                </div>

                <ul className="mt-6 space-y-3 border-t border-[#F0F0F5] pt-5 text-sm text-[#111118]">
                  {cap.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#27976B]"
                        aria-hidden={true}
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>

        <p className="mt-10 text-center text-sm text-[#707074]">
          Simulated LKR budgets are never real money. Cardano Preprod test ADA has no monetary value.
        </p>
      </div>
    </section>
  );
};
