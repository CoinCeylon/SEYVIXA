// SourceX AI Live Supplier Intelligence TSX Render Tests (SX-UI-01..SX-UI-02)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SourceXSearchRun } from '@seyvixa/shared';
import { getMockProcurementDetail } from '../../lib/api.ts';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/link') return next('next/link.js', context);
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && context.parentURL) {
        for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) {
          const url = new URL(specifier + ext, context.parentURL);
          if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
        }
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (url.endsWith('.tsx')) {
      const src = readFileSync(fileURLToPath(url), 'utf8');
      const { code } = swc.transformSync(src, {
        filename: fileURLToPath(url),
        jsc: {
          parser: { syntax: 'typescript', tsx: true },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'es6' },
      });
      return { format: 'module', source: code, shortCircuit: true };
    }
    return next(url, context);
  },
});

const { default: SourceXPanel } = await import('./SourceXPanel.tsx');

const LIVE_RUN: SourceXSearchRun = {
  id: '99999999-9999-4999-8999-999999999991',
  procurement_id: '11111111-1111-4111-8111-111111111111',
  owner_id: '00000000-0000-4000-8000-000000000001',
  status: 'SUCCEEDED',
  source_mode: 'serper_live',
  query_params: { product_name: 'Eco hotel guest kits', location: 'Colombo, Sri Lanka' },
  queries_executed: ['Eco hotel guest kits wholesale bulk supplier Colombo Sri Lanka'],
  candidates: [
    {
      candidate_id: 'sx-live-abc1234567-1',
      procurement_id: '11111111-1111-4111-8111-111111111111',
      supplier_name: 'Ceylon Eco Hospitality Pvt Ltd',
      website: 'https://ceyloneco.lk',
      public_contact: '+94 11 234 5678 · sales@ceyloneco.lk',
      product_name: 'Eco Hotel Guest Kits',
      product_description: 'Biodegradable guest kits in Colombo, Sri Lanka.',
      advertised_unit_price: '690.00',
      currency: 'LKR',
      estimated_total_lkr: '69000.00',
      availability_status: 'in_stock',
      delivery_days: 4,
      location: 'Colombo, Sri Lanka',
      source_urls: ['https://ceyloneco.lk/guest-kits'],
      retrieved_at: '2026-12-08T11:00:00.000Z',
      content_sha256: 'a'.repeat(64),
      freshness: 'live',
      price_status: 'advertised',
      eligibility_status: 'unknown',
      lifecycle_stage: 'CONTACT_AVAILABLE',
      duplicate_sources_merged: 1,
      injection_signal_detected: true,
      conflicts: ['Prompt-injection signal detected in untrusted supplier content; directives quarantined.'],
      non_compliance_reasons: ['Public web listing is unconfirmed — cannot settle without a confirmed quotation.'],
      missing_fields: [],
      evidence_claims: [
        {
          field: 'advertised_price',
          value: 'LKR 690.00 (advertised — unconfirmed)',
          source_url: 'https://ceyloneco.lk/guest-kits',
          excerpt: 'Eco guest kits LKR 690 in stock',
          retrieved_at: '2026-12-08T11:00:00.000Z',
        },
      ],
      classification: {
        discovered_supplier: true,
        advertised_price: true,
        unconfirmed_quotation: true,
        confirmed_quotation: false,
        eligibility_verified: false,
        settlement_ready: false,
      },
    },
  ],
  denied_operations: [],
  failure_reason: null,
  failure_detail: null,
  metrics: {
    queries_used: 1,
    sources_retrieved: 2,
    duplicates_merged: 1,
    injection_signals: 1,
    latency_ms: 410,
  },
  created_at: '2026-12-08T11:00:00.000Z',
};

describe('SourceXPanel real TSX rendering (SX-UI-01..SX-UI-02)', () => {
  it('SX-UI-01: renders search form, live mode badge, supplier cards, comparison table, 6-stage badge, provenance, and history', () => {
    const detail = getMockProcurementDetail();
    detail.sourcex_history = [LIVE_RUN];

    const html = renderToStaticMarkup(React.createElement(SourceXPanel, { detail, source: 'api' }));

    assert.ok(html.includes('<search>'), 'Should wrap search form in native <search>');
    assert.ok(html.includes('<fieldset'), 'Should group search parameters in <fieldset>');
    assert.ok(html.includes('Live Search (Serper)'));
    assert.ok(html.includes('Ceylon Eco Hospitality Pvt Ltd'));
    assert.ok(html.includes('Contact Available'));
    assert.ok(html.includes('Advertised — Unconfirmed'));
    assert.ok(html.includes('1 duplicate listing(s) merged'));
    assert.ok(html.includes('Prompt-Injection Quarantined'));
    assert.ok(html.includes('https://ceyloneco.lk/guest-kits'));
    assert.ok(html.includes('role="region"'));
    assert.ok(html.includes('tabindex="0"'));
    assert.ok(html.includes('scope="col"'));
    assert.ok(html.includes('Owner-Scoped Search History (1)'));
    assert.ok(!html.includes('SERPER_API_KEY'));
  });

  it('SX-UI-02: renders failed search explanation and honest offline mock fixture state', () => {
    const detail = getMockProcurementDetail();
    detail.sourcex_history = [
      {
        ...LIVE_RUN,
        id: '99999999-9999-4999-8999-999999999992',
        status: 'FAILED',
        source_mode: 'unavailable',
        candidates: [],
        denied_operations: [{ operation: 'SEARCH', target: 'eco kits Colombo', reason_code: 'SERPER_UNCONFIGURED' }],
        failure_reason: 'SERPER_UNCONFIGURED',
        failure_detail: 'Server-side SERPER_API_KEY is not configured.',
      },
    ];

    const html = renderToStaticMarkup(React.createElement(SourceXPanel, { detail, source: 'mock' }));

    assert.ok(html.includes('Synthetic Benchmark Fixture / Offline Preview'));
    assert.ok(html.includes('role="alert"'));
    assert.ok(html.includes('SERPER_UNCONFIGURED'));
    assert.ok(html.includes('disabled=""'));
  });
});
