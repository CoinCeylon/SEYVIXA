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
  it('renders IntentGuardPanel TSX to HTML with extracted requirements, confirmation checkbox, and safe no_proposal state', async () => {
    const IntentGuardPanel = await loadTsxComponent<
      React.ComponentType<{ detail: ProcurementDetailResponse; source: 'api' | 'mock' }>
    >('../app/components/IntentGuardPanel.tsx');
    const html = renderToStaticMarkup(
      React.createElement(IntentGuardPanel, { detail: sampleDetail, source: 'api' })
    );
    assert.ok(html.includes('IntentGuard AI'));
    assert.ok(html.includes('100 units'));
    assert.ok(html.includes('5 days'));
    assert.ok(html.includes('LKR 120000.00'));
    assert.ok(html.includes('Owner confirms extracted constraints'));
    assert.ok(html.includes('SourceX AI Discovered Suppliers'));
    assert.ok(html.includes('Ceylon Eco Hospitality Supplies'));
    assert.ok(html.includes('69000.00'));
    assert.ok(html.includes('https://ceyloneco.example/guest-kits'));
    assert.ok(html.includes('Advertised — Unconfirmed'));
    assert.ok(html.includes('Synthetic Serper'));
    assert.ok(html.includes('scope="col"'));
    assert.ok(html.includes('no_proposal'));
    assert.equal(aiPanelsLib.detectLanguageLabel('100 தொகுப்பு 5 நாட்களில்'), 'Tamil (ta)');
    assert.equal(aiPanelsLib.detectLanguageLabel('කට්ටල 100 දින 5'), 'Sinhala (si)');

    // Procurement isolation: an unrelated procurement ID must NOT display another procurement's benchmark candidates
    const otherHtml = renderToStaticMarkup(
      React.createElement(IntentGuardPanel, {
        detail: {
          ...sampleDetail,
          procurement: {
            ...sampleDetail.procurement,
            id: '40000000-0000-4000-8000-000000000099',
          },
        },
        source: 'api',
      })
    );
    assert.equal(otherHtml.includes('Ceylon Eco Hospitality Supplies'), false);
    assert.ok(otherHtml.includes('No SourceX supplier discovery results recorded for procurement 40000000-0000-4000-8000-000000000099 yet.'));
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
