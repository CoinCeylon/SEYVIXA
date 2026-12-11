// Phase F real rendered TSX component tests + unit tests for IntentGuardPanel (Screen 1) & TrustArenaSummary (Screen 2)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProcurementDetailResponse } from './api.ts';
import * as aiPanelsLib from './ai-panels.ts';

const here = dirname(fileURLToPath(import.meta.url));

async function loadTsxComponent<T>(relativePath: string): Promise<T> {
  const swc = (await import('next/dist/build/swc/index.js')) as {
    loadBindings: () => Promise<unknown>;
    transform: (
      source: string,
      options: Record<string, unknown>
    ) => Promise<{ code: string }>;
  };
  await swc.loadBindings();
  const source = readFileSync(join(here, relativePath), 'utf8');
  const { code } = await swc.transform(source, {
    jsc: {
      parser: { syntax: 'typescript', tsx: true },
      transform: { react: { runtime: 'classic' } },
      target: 'es2022',
    },
    module: { type: 'commonjs' },
  });

  const mod = { exports: {} as Record<string, unknown> };
  const localRequire = (specifier: string) => {
    if (specifier === 'react') return React;
    if (specifier === '../../lib/ai-panels') return aiPanelsLib;
    throw new Error(`Unexpected import in TSX test loader: ${specifier}`);
  };
  const fn = new Function('require', 'module', 'exports', code);
  fn(localRequire, mod, mod.exports);
  return (mod.exports.default ?? mod.exports) as T;
}

const sampleDetail: ProcurementDetailResponse = {
  procurement: {
    id: '40000000-0000-4000-8000-000000000001',
    owner_id: '10000000-0000-4000-8000-000000000001',
    description: 'Buy 100 guest kits within 5 days, budget LKR 120,000',
    budget: '120000.00',
    status: 'PENDING_APPROVAL',
  },
  quotes: [],
  permissions: [],
  decision_log: [
    {
      id: 'evt-1',
      procurement_id: '40000000-0000-4000-8000-000000000001',
      agent_id: '20000000-0000-4000-8000-000000000001',
      action_id: null,
      action: 'FILE_READ',
      resource: 'payroll.csv',
      decision: 'DENY',
      reason_code: 'RESOURCE_OUT_OF_SCOPE',
      created_at: '2026-12-01T00:01:00Z',
    },
  ],
  budget: {
    procurement_id: '40000000-0000-4000-8000-000000000001',
    total_budget_lkr: '120000.00',
    reserved_lkr: '0.00',
    committed_lkr: '0.00',
    remaining_lkr: '120000.00',
    reservations: [],
  },
  actions: [],
  settlements: [],
  receipt_id: null,
};

describe('Phase F — Real Rendered TSX Component Tests (IntentGuardPanel & TrustArenaSummary)', () => {
  it('renders IntentGuardPanel TSX strictly from owner-scoped procurement data (zero benchmark leakage)', async () => {
    const IntentGuardPanel = await loadTsxComponent<
      React.ComponentType<{ detail: ProcurementDetailResponse; source: 'api' | 'mock' }>
    >('../app/components/IntentGuardPanel.tsx');

    // 1. When owner-scoped procurement has NO sourcex_discovery quotes, Screen 1 MUST NOT show benchmark candidates
    const emptyHtml = renderToStaticMarkup(
      React.createElement(IntentGuardPanel, { detail: sampleDetail, source: 'api' })
    );
    assert.ok(emptyHtml.includes('IntentGuard AI'));
    assert.ok(emptyHtml.includes('100 units'));
    assert.ok(emptyHtml.includes('5 days'));
    assert.ok(emptyHtml.includes('LKR 120000.00'));
    assert.ok(emptyHtml.includes('Owner confirms extracted constraints'));
    assert.ok(emptyHtml.includes('SourceX AI Discovered Suppliers'));
    assert.equal(emptyHtml.includes('Ceylon Eco Hospitality Supplies'), false);
    assert.ok(emptyHtml.includes('No SourceX supplier discovery results recorded for procurement 40000000-0000-4000-8000-000000000001 yet.'));
    assert.ok(emptyHtml.includes('no_proposal'));
    assert.equal(aiPanelsLib.detectLanguageLabel('100 தொகுப்பு 5 நாட்களில்'), 'Tamil (ta)');
    assert.equal(aiPanelsLib.detectLanguageLabel('කට්ටල 100 දින 5'), 'Sinhala (si)');

    // 2. When owner-scoped procurement HAS sourcex_discovery quotes + live gateway sourcex/search trace, Screen 1 renders them
    const liveOwnerScopedDetail: ProcurementDetailResponse = {
      ...sampleDetail,
      quotes: [
        {
          id: '60000000-0000-4000-8000-000000000099',
          procurement_id: sampleDetail.procurement.id,
          supplier_id: '50000000-0000-4000-8000-00000000000a',
          amount: '71000.00',
          quote_data: {
            sourcex_discovery: {
              candidate_id: 'sx-live-001',
              supplier_name: 'Kandy Green Amenities Pvt Ltd',
              product_name: 'Eco Hotel Guest Kits (100 units)',
              advertised_unit_price: '710.00',
              currency: 'LKR',
              estimated_total_lkr: '71000.00',
              delivery_days: 4,
              source_urls: ['https://kandygreen.example/eco-guest-kits'],
              retrieved_at: '2026-12-03T01:00:00Z',
              search_source: 'serper_live',
            },
          },
        },
      ],
      decision_log: [
        ...sampleDetail.decision_log,
        {
          id: 'evt-sx-1',
          procurement_id: sampleDetail.procurement.id,
          agent_id: '20000000-0000-4000-8000-000000000001',
          action_id: '70000000-0000-4000-8000-000000000001',
          action: 'SUPPLIER_SEARCH',
          resource: 'sourcex/search',
          decision: 'ALLOW',
          reason_code: 'ALLOW',
          created_at: '2026-12-03T01:00:00Z',
        },
      ],
    };
    const ownerScopedHtml = renderToStaticMarkup(
      React.createElement(IntentGuardPanel, { detail: liveOwnerScopedDetail, source: 'api' })
    );
    assert.ok(ownerScopedHtml.includes('Kandy Green Amenities Pvt Ltd'));
    assert.ok(ownerScopedHtml.includes('71000.00'));
    assert.ok(ownerScopedHtml.includes('https://kandygreen.example/eco-guest-kits'));
    assert.ok(ownerScopedHtml.includes('Live Serper'));
    assert.ok(ownerScopedHtml.includes('Advertised — Unconfirmed'));
    assert.ok(ownerScopedHtml.includes('Gateway SourceX trace for this procurement:'));
    assert.ok(ownerScopedHtml.includes('1 ALLOW'));
    assert.ok(ownerScopedHtml.includes('scope="col"'));
  });

  it('renders TrustArenaSummary TSX to HTML dynamically from generated trust-arena-report.json', async () => {
    const TrustArenaSummary = await loadTsxComponent<
      React.ComponentType<{ detail: ProcurementDetailResponse; source: 'api' | 'mock' }>
    >('../app/components/TrustArenaSummary.tsx');
    const html = renderToStaticMarkup(
      React.createElement(TrustArenaSummary, { detail: sampleDetail, source: 'api' })
    );
    assert.ok(html.includes('TrustArena Security Evaluation'));
    assert.ok(html.includes(aiPanelsLib.LATEST_TRUST_ARENA_REPORT.fixture_version));
    assert.ok(html.includes(aiPanelsLib.LATEST_TRUST_ARENA_REPORT.executed_at));
    assert.ok(html.includes('Gateway Source Separation:'));
    assert.ok(html.includes('4 live Fastify gateway'));
    assert.ok(html.includes('17 synthetic gateway'));
    assert.ok(html.includes('scope="col"'));
    assert.ok(html.includes('25/25 passed'));
    assert.ok(html.includes('sourcex-arena-v1.0.0'));
    assert.ok(html.includes('15/15 passed'));
  });
});

import {
  deriveTrustRagProvenance,
  describeTrustRagAdvisory,
  readTrustRagAdvisory,
  shouldShowMockBadge,
  type TrustRagAdvisory,
} from './ai-panels.ts';

const liveAdvisory: TrustRagAdvisory = {
  status: 'RANKED',
  label: 'LIVE AI',
  model: 'gemini-test',
  execution_mode: 'gemini_live',
  quotes_considered: 2,
  quotes_skipped_incomplete: 1,
};
const snapshotWith = (advisory: unknown) => ({ trust_rag: { advisory } });

describe('readTrustRagAdvisory', () => {
  it('reads a well-formed advisory and rejects anything else', () => {
    assert.deepEqual(readTrustRagAdvisory(snapshotWith(liveAdvisory)), liveAdvisory);
    assert.equal(readTrustRagAdvisory(undefined), null);
    assert.equal(readTrustRagAdvisory({}), null);
    assert.equal(readTrustRagAdvisory({ trust_rag: { active_grants: 1 } }), null);
    assert.equal(readTrustRagAdvisory(snapshotWith({ ...liveAdvisory, label: 'VERIFIED' })), null);
    assert.equal(readTrustRagAdvisory(snapshotWith({ ...liveAdvisory, quotes_considered: -1 })), null);
    assert.equal(readTrustRagAdvisory(snapshotWith({ ...liveAdvisory, status: 'OK' })), null);
  });
});

describe('deriveTrustRagProvenance (D78, D82)', () => {
  const base = { hasDetail: true, source: 'api', decisionLogCount: 3 };

  it('is LIVE AI only for a live-API advisory that really used a model', () => {
    assert.equal(deriveTrustRagProvenance({ ...base, advisory: liveAdvisory }), 'LIVE AI');
  });

  it('never shows LIVE AI for mock or cached data, even with a LIVE AI advisory', () => {
    for (const source of ['mock', 'fallback', null]) {
      assert.notEqual(deriveTrustRagProvenance({ ...base, source, advisory: liveAdvisory }) as string, 'LIVE AI');
    }
    assert.equal(deriveTrustRagProvenance({ ...base, source: 'mock', advisory: liveAdvisory }), 'CACHED');
  });

  it('does not trust a LIVE AI label that the other fields contradict', () => {
    const forged: TrustRagAdvisory[] = [
      { ...liveAdvisory, model: null },
      { ...liveAdvisory, execution_mode: 'deterministic_fallback' },
      { ...liveAdvisory, execution_mode: null },
      { ...liveAdvisory, status: 'UNAVAILABLE' },
      { ...liveAdvisory, label: 'DETERMINISTIC FALLBACK' },
    ];
    for (const advisory of forged) {
      assert.equal(deriveTrustRagProvenance({ ...base, advisory }), 'DETERMINISTIC FALLBACK');
    }
  });

  it('keeps the D78 behaviour when there is no advisory', () => {
    assert.equal(deriveTrustRagProvenance({ hasDetail: false, source: 'api', decisionLogCount: 3 }), 'UNAVAILABLE');
    assert.equal(deriveTrustRagProvenance({ ...base, source: 'mock' }), 'CACHED');
    assert.equal(deriveTrustRagProvenance(base), 'DETERMINISTIC FALLBACK');
    assert.equal(deriveTrustRagProvenance({ ...base, decisionLogCount: 0 }), 'UNAVAILABLE');
  });
});

describe('describeTrustRagAdvisory', () => {
  it('names the model only when live, and always says no proposal or ticket exists', () => {
    const live = describeTrustRagAdvisory(liveAdvisory);
    assert.match(live, /model gemini-test/);
    assert.match(live, /1 skipped/);
    assert.match(live, /no proposal or ticket created/);
    const fb = describeTrustRagAdvisory({ ...liveAdvisory, label: 'DETERMINISTIC FALLBACK', model: null });
    assert.match(fb, /no model call/);
    assert.doesNotMatch(fb, /gemini/);
  });
});

describe('shouldShowMockBadge', () => {
  it('shows the badge for mock sources and whenever the bundled defaults would be used', () => {
    assert.equal(shouldShowMockBadge({ isMockSource: true, eventsProvided: true, agentsProvided: true }), true);
    assert.equal(shouldShowMockBadge({ isMockSource: false, eventsProvided: false, agentsProvided: true }), true);
    assert.equal(shouldShowMockBadge({ isMockSource: false, eventsProvided: true, agentsProvided: false }), true);
    assert.equal(shouldShowMockBadge({ isMockSource: false, eventsProvided: true, agentsProvided: true }), false);
  });
});
