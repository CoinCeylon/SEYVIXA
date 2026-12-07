import React from 'react';
import { HeroSection } from '../../components/landing/HeroSection';
import { AgenticDiagramSection } from '../../components/landing/AgenticDiagramSection';
import { EmbeddedTrustSection } from '../../components/landing/EmbeddedTrustSection';
import { AiCapabilitiesSection } from '../../components/landing/AiCapabilitiesSection';
import { GovernedGovernanceSection } from '../../components/landing/GovernedGovernanceSection';
import { UserStoriesSection } from '../../components/landing/UserStoriesSection';
import { BlockchainSection } from '../../components/landing/BlockchainSection';
import { UseCaseSimulation } from '../../components/landing/UseCaseSimulation';
import { LatestChangelogSection } from '../../components/landing/LatestChangelogSection';
import { FinalCta } from '../../components/landing/FinalCta';

export const LandingPage: React.FC = () => {
  return (
    <div className="flex flex-col">
      {/* 1. Hero Section (Screenshot 1: Heading, Video Trigger Card, Logos Strip) */}
      <HeroSection />

      {/* 2. Signature 5-Column Agentic Diagram (Screenshot 2: Requests -> Center Dark Card -> Results) */}
      <AgenticDiagramSection />

      {/* 3. Embedded Trust Section (Screenshot 3: 3 Layered UI cards + 4 bottom links) */}
      <EmbeddedTrustSection />

      {/* 3b. Six Specialized AI Capabilities (TrustRAG, IntentGuard, TrustArena, SourceX, ActionTwin, QuoteShield) */}
      <AiCapabilitiesSection />

      {/* 4. Governed Governance Section (Screenshot 4: 4 Pill Tabs + App Query Mockup + Brands) */}
      <GovernedGovernanceSection />

      {/* 5. Customer Stories & User Reviews (Screenshot 5: Brex Top Card + 3 Review Cards Alcon, Drata, Webflow) */}
      <UserStoriesSection />

      {/* 6. Dual Blockchain Trust Layer: Cardano Escrow & Midnight ZK Privacy */}
      <BlockchainSection />

      {/* 7. Real-World Interactive Procurement Simulation (50 office chairs scenario) */}
      <UseCaseSimulation />

      {/* 8. Latest in SEYVIXA & Changelog (Screenshot 6: 3 Dark Cards + 4 Changelog Horizontal Pills) */}
      <LatestChangelogSection />

      {/* 9. Dark Shimmer CTA Section with Dual Action Cards */}
      <FinalCta />
    </div>
  );
};
