// DV5 B–D, Blueprint 4.3/11/13: render the components used by the pages, not label helpers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getMockProcurementDetail } from '../../lib/api.ts';

// Reuse Next's installed compiler for TSX; no test dependency or application loader is added.
const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/link') return next('next/link.js', context);
    try { return next(specifier, context); } catch (error) {
      if (specifier.startsWith('.') && context.parentURL) {
        for (const ext of ['.ts', '.tsx']) {
          const url = new URL(specifier + ext, context.parentURL);
          if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
        }
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (url.endsWith('.json')) return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}`, shortCircuit: true };
    if (url.endsWith('.tsx')) return { format: 'module', source: swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
      filename: fileURLToPath(url), jsc: { target: 'es2022', parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'es6' },
    }).code, shortCircuit: true };
    return next(url, context);
  },
});

const { WorkspaceData } = await import('./QuoteTable.tsx');
const { TrustData } = await import('./PermissionsTable.tsx');
const { StoredSettlementSummary, default: CardanoEscrowCard } = await import('./CardanoEscrowCard.tsx');
const { default: ReceiptCard } = await import('./ReceiptCard.tsx');
const { default: MidnightCard } = await import('./MidnightCard.tsx');
const render = (component: React.ElementType, props: object) => renderToStaticMarkup(React.createElement(component, props));

test('DV5 Screen 1 renders stored rows without a mock label, marks fallback and preserves empty lists', () => {
  const detail = getMockProcurementDetail();
  detail.procurement.description = 'Stored towels request';
  const live = render(WorkspaceData, { detail, source: 'api' });
  assert.match(live, /Stored towels request/);
  assert.doesNotMatch(live, /Mock fixture/);
  assert.match(render(WorkspaceData, { detail, source: 'mock' }), /Mock fixture/);
  assert.equal((live.match(/Lowest eligible price/g) ?? []).length, 1);
  assert.match(live, /Agent activity \(/);
  assert.doesNotMatch(live, /ZK eligibility proofs/);
  const empty = render(WorkspaceData, { detail: { ...detail, quotes: [], decision_log: [] }, source: 'api' });
  assert.doesNotMatch(empty, /Cotton bed linen|SUPPLIER_SEARCH/);
});

test('DV5 Screen 2 renders permission identities, real budget summary and honest unavailable state without fake numbers', async () => {
  const { default: BudgetGauge } = await import('./BudgetGauge.tsx');
  const detail = getMockProcurementDetail();
  detail.permissions[0]!.agent_name = 'Stored Finance identity';
  const live = render(TrustData, { detail, source: 'api' });
  assert.match(live, /Stored Finance identity/);
  assert.match(live, /What the agents are allowed to do/);
  assert.match(live, /Gateway decision log/);
  assert.doesNotMatch(live, /Mock fixture|Re-activate|>Revoke</);
  assert.match(render(TrustData, { detail, source: 'mock' }), /Mock fixture/);
  assert.match(render(TrustData, { detail: { ...detail, permissions: [] }, source: 'api' }), /No delegated agent grants/);
  const unavailable = render(BudgetGauge, { budget: null, error: 'Budget summary is temporarily unavailable.' });
  assert.match(unavailable, /Budget summary unavailable/);
  assert.doesNotMatch(unavailable, /120,000/);
});

test('DV5 Screen 3 renders actual summary rows and unverified receipt without mock business data', () => {
  const detail = getMockProcurementDetail();
  const id = detail.procurement.id;
  detail.actions = [{ id, action_type: 'ESCROW_LOCK', status: 'UNKNOWN', external_ref: 'b'.repeat(64) }];
  detail.settlements = [{ id, chain: 'cardano', network: 'preprod', kind: 'ESCROW_LOCK', tx_hash: 'b'.repeat(64), escrow_utxo_ref: null, action_commitment: null, status: 'SUBMITTED' }];
  const live = render(StoredSettlementSummary, { detail });
  assert.match(live, /UNKNOWN/);
  assert.match(live, /SUBMITTED/);
  assert.match(live, /https:\/\/preprod.cardanoscan.io\/transaction\/b{64}/);
  assert.doesNotMatch(live, /MOCK SETTLEMENT FIXTURE/);
  assert.doesNotMatch(render(MidnightCard, { isMockData: true }), /Zero-Knowledge Verification|PROOF VERIFIED/);
  assert.match(render(MidnightCard, { isMockData: true }), /simulated/i);
  const receipt = render(ReceiptCard, { receipt: { receipt_id: id, verified: false, tampered: false, key_fingerprint: '' }, isMockData: false });
  assert.match(receipt, /Not checked/);
  assert.doesNotMatch(receipt, /MOCK RECEIPT|70000|70,000/);
  assert.match(render(CardanoEscrowCard, { isMockData: true }), /MOCK SETTLEMENT FIXTURE/);
  const empty = render(StoredSettlementSummary, { detail: { ...detail, actions: [], settlements: [] } });
  assert.match(empty, /No stored actions/);
  assert.match(empty, /No stored chain settlements/);
});
