import React, { lazy } from 'react';
import { LazySection } from '../../components/landing/LazySection';
import { useSmoothScroll } from '../../hooks/useSmoothScroll';
import { HeroSection } from '../../components/landing/HeroSection';
const AgenticDiagramSection = lazy(() => import('../../components/landing/AgenticDiagramSection').then((m) => ({ default: m.AgenticDiagramSection })));
const EmbeddedTrustSection = lazy(() => import('../../components/landing/EmbeddedTrustSection').then((m) => ({ default: m.EmbeddedTrustSection })));
const AiCapabilitiesSection = lazy(() => import('../../components/landing/AiCapabilitiesSection').then((m) => ({ default: m.AiCapabilitiesSection })));
const GovernedGovernanceSection = lazy(() => import('../../components/landing/GovernedGovernanceSection').then((m) => ({ default: m.GovernedGovernanceSection })));
const BlockchainSection = lazy(() => import('../../components/landing/BlockchainSection').then((m) => ({ default: m.BlockchainSection })));
const UseCaseSimulation = lazy(() => import('../../components/landing/UseCaseSimulation').then((m) => ({ default: m.UseCaseSimulation })));
const FinalCta = lazy(() => import('../../components/landing/FinalCta').then((m) => ({ default: m.FinalCta })));

export const LandingPage: React.FC = () => {
  useSmoothScroll();
  return (
    <div className="flex flex-col">
      {/* 1. Hero Section (Screenshot 1: Heading, Video Trigger Card, Logos Strip) */}
      <HeroSection />

      {/* 2. Signature 5-Column Agentic Diagram (Screenshot 2: Requests -> Center Dark Card -> Results) */}
      <LazySection><AgenticDiagramSection /></LazySection>

      {/* 3. Embedded Trust Section (Screenshot 3: 3 Layered UI cards + 4 bottom links) */}
      <LazySection><EmbeddedTrustSection /></LazySection>

      {/* 3b. Six Specialized AI Capabilities (TrustRAG, IntentGuard, TrustArena, SourceX, ActionTwin, QuoteShield) */}
      <LazySection><AiCapabilitiesSection /></LazySection>

      {/* 4. Governed Governance Section (Screenshot 4: 4 Pill Tabs + App Query Mockup + Brands) */}
      <LazySection><GovernedGovernanceSection /></LazySection>

      {/* 5. Customer Stories & User Reviews (Screenshot 5: Brex Top Card + 3 Review Cards Alcon, Drata, Webflow) */}

      {/* 6. Dual Blockchain Trust Layer: Cardano Escrow & Midnight ZK Privacy */}
      <LazySection><BlockchainSection /></LazySection>

      {/* 7. Real-World Interactive Procurement Simulation (50 office chairs scenario) */}
      <LazySection><UseCaseSimulation /></LazySection>

      {/* 8. Latest in SEYVIXA & Changelog (Screenshot 6: 3 Dark Cards + 4 Changelog Horizontal Pills) */}

      {/* 9. Dark Shimmer CTA Section with Dual Action Cards */}
      <LazySection><FinalCta /></LazySection>
    </div>
  );
};
