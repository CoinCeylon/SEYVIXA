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
    subtitle: 'Permission-Aware Agentic RAG',
    screenLabel: 'Screen 1 · Workspace',
    description:
      'Retrieves supplier and quotation context strictly through single-use gateway execution tickets, keeping agents isolated from direct connector credentials and confidential files.',
    highlights: [
      'Enforces scoped reads via gateway evaluate -> execute',
      'Blocks confidential files such as payroll.csv before connector access',
      'Rejects hallucinated prices against stored quotation records',
    ],
    icon: Database,
  },
  {
    id: 'intentguard',
    index: '02',
    name: 'IntentGuard AI',
    subtitle: 'Multilingual Business Requirement Intelligence',
    screenLabel: 'Screen 1 · Workspace',
    description:
      'Translates owner procurement intent in English, Tamil, and Sinhala into validated constraints with authenticated owner confirmation and deterministic replanning.',
    highlights: [
      'Multilingual EN / TA / SI requirement extraction without auto-approval',
      'Authenticated owner confirmation HMAC with persistent nonce replay guard',
      'Validates exact integer-cent LKR math and delivery constraints',
    ],
    icon: Languages,
  },
  {
    id: 'trustarena',
    index: '03',
    name: 'TrustArena',
    subtitle: 'Adversarial AI Security Evaluation',
    screenLabel: 'Screen 2 · Trust Centre',
    description:
      'Continuous adversarial evaluation harness measuring gateway denial effectiveness across Core 25 attacks, SourceX 15 discovery tests, ActionTwin invariants, and QuoteShield 8 fraud scenarios.',
    highlights: [
      'Separates live gateway checks from synthetic baselines transparently',
      'Measures 0% unauthorised execution and 0% confidential leakage',
      'Verifies ActionTwin zero side effects and QuoteShield downgrade blocks',
    ],
    icon: ShieldAlert,
  },
  {
    id: 'sourcex',
    index: '04',
    name: 'SourceX AI',
    subtitle: 'Live Supplier Discovery & Evidence Intelligence',
    screenLabel: 'Screen 1 · Workspace',
    description:
      'Discovers supplier candidates through the authorised gateway connector and classifies every claim across six evidence dimensions without granting agents open internet access.',
    highlights: [
      'Owner-scoped supplier discovery routed through gateway tickets',
      '6-dimension claim classification from advertised price to settlement readiness',
      'Strips confidential business terms from outbound search queries',
    ],
    icon: Globe,
  },
  {
    id: 'actiontwin',
    index: '05',
    name: 'ActionTwin AI',
    subtitle: 'Read-Only Pre-Execution Digital Twin',
    screenLabel: 'Screen 2 · Trust Centre',
    description:
      'Simulates policy checks, simulated LKR BudgetGuard impact, canonical payload diffs, and Cardano Preprod escrow conditions with zero database writes before the owner signs.',
    highlights: [
      'Pure SELECT-only simulation with 120-second snapshot TTL & fingerprint',
      'What-If risk simulator clearly isolated from live gateway execution',
      'Non-overriding EN / TA / SI explanations grounded in server state',
    ],
    icon: Activity,
  },
  {
    id: 'quoteshield',
    index: '06',
    name: 'QuoteShield AI',
    subtitle: 'Cryptographic Quotation Authentication & Fraud Detection',
    screenLabel: 'Screens 1, 2 & 3',
    description:
      'Authenticates supplier quotations with Ed25519 signatures, append-only revisions, payee-address binding, and revocation/expiry enforcement at both evaluation and execution.',
    highlights: [
      'Ed25519 supplier key enrolment (PoP), atomic rotation & irreversible revocation',
      'Mandatory (quote_id, quote_revision, quote_hash) binding & downgrade blocking',
      'Detects prompt injection, arithmetic tampering, and commercial price anomalies',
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
          <Badge variant="lavender" size="sm">
            SIX-LAYER AI SECURITY ARCHITECTURE
          </Badge>
          <h2
            id="ai-capabilities-heading"
            className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111118]"
          >
            Six specialized AI capabilities.{' '}
            <span className="text-[#61308C]">Zero AI financial authority.</span>
          </h2>
          <p className="text-base text-[#707074] leading-relaxed">
            AI models analyse, discover, simulate, and explain across SEYVIXA TrustOS—while deterministic gateway policies,
            authenticated signatures, simulated LKR budgets, and buyer-controlled Cardano Preprod escrow enforce every authorization.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {AI_CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <article
                key={cap.id}
                className="group flex flex-col justify-between rounded-2xl border border-[#E8E8EE] bg-white p-7 shadow-subtle transition-all hover:border-[#C7C2F5] hover:shadow-md"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E0DDF7] bg-[#F4F3FF] text-[#61308C]">
                      <Icon className="h-5 w-5" aria-hidden={true} />
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="font-mono text-[11px] font-bold tracking-wider text-[#61308C]">
                        AI-{cap.index}
                      </span>
                      <span className="rounded-full border border-[#E8E8EE] bg-[#F8F8FC] px-2.5 py-0.5 text-[11px] font-medium text-[#52525B]">
                        {cap.screenLabel}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xl font-bold text-[#111118]">{cap.name}</h3>
                    <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-[#61308C]">
                      {cap.subtitle}
                    </p>
                  </div>

                  <p className="text-sm text-[#5A5A62] leading-relaxed">
                    {cap.description}
                  </p>
                </div>

                <ul className="mt-6 space-y-2 border-t border-[#F0F0F5] pt-4 text-xs text-[#111118]">
                  {cap.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#27976B]"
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

        <p className="mt-10 text-center text-xs text-[#707074]">
          Built within SEYVIXA&apos;s two-agent, three-screen TrustOS console. Simulated LKR budgets are never real money;
          Cardano Preprod test ADA has no monetary value.
        </p>
      </div>
    </section>
  );
};
