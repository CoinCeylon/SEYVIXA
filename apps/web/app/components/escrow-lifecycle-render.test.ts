// Cardano Preprod 9-State Escrow Lifecycle Dashboard TSX Render Tests (CE-UI-01..CE-UI-02)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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

const { default: EscrowLifecycleTracker } = await import('./EscrowLifecycleTracker.tsx');

const LOCK_TX = '81d0df508315e3dc2d7a160d0f524dc9a07c146ed8deb8258edf65b637f947c8';
const RELEASE_TX = 'f29ebca4216fd1d0ece8167a4a868555afded85a8c3a7637fdd8b58baa279a74';

describe('EscrowLifecycleTracker real TSX rendering (CE-UI-01..CE-UI-02)', () => {
  it('CE-UI-01: renders all 9 lifecycle states, Preprod badge, tADA amount, addresses, explorer links, and Reconcile button', () => {
    const detail = getMockProcurementDetail();
    detail.escrow_lifecycle = {
      procurement_id: detail.procurement.id,
      state: 'RELEASED',
      network: 'preprod',
      script_address: 'addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0',
      locked_amount_tada: '5.000000',
      buyer_address: 'addr_test1qqncxl2l8pq7xu79zrsznhmmc57ppzldw05l604dxkl8j78ykvm8c98628g6k3wwezr69ktdnqhzs6cfvjehwct2uc3q7mx4at',
      supplier_payee_address: 'addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqscyrspc',
      lock_action_id: '55555555-5555-4555-8555-555555555551',
      lock_tx_hash: LOCK_TX,
      lock_explorer_url: `https://preprod.cardanoscan.io/transaction/${LOCK_TX}`,
      lock_utxo_ref: `${LOCK_TX}#0`,
      settlement_action_id: '55555555-5555-4555-8555-555555555552',
      settlement_kind: 'ESCROW_RELEASE',
      settlement_tx_hash: RELEASE_TX,
      settlement_explorer_url: `https://preprod.cardanoscan.io/transaction/${RELEASE_TX}`,
      confirmations: 42,
      block_height: 5462832,
      verified_on_chain: true,
      reconciled_at: '2026-12-08T16:00:00.000Z',
      failure_reason: null,
    };

    const html = renderToStaticMarkup(React.createElement(EscrowLifecycleTracker, { detail }));

    for (const label of [
      'Awaiting wallet connection',
      'Awaiting buyer authorization',
      'Transaction submitted',
      'Awaiting blockchain confirmation',
      'Escrow locked',
      'Awaiting release authorization',
      'Released',
      'Refunded',
      'Failed',
    ]) {
      assert.ok(html.includes(label), `Missing lifecycle stage: ${label}`);
    }
    assert.ok(html.includes('aria-current="step"'));
    assert.ok(html.includes('Network: PREPROD'));
    assert.ok(html.includes('5.000000 tADA'));
    assert.ok(html.includes(`https://preprod.cardanoscan.io/transaction/${LOCK_TX}`));
    assert.ok(html.includes(`https://preprod.cardanoscan.io/transaction/${RELEASE_TX}`));
    assert.ok(html.includes('Reconcile with Preprod'));
    assert.ok(html.includes('42 confirmation(s)'));
  });

  it('CE-UI-02: renders FAILED state with explicit alert banner and unconfirmed warning', () => {
    const detail = getMockProcurementDetail();
    detail.escrow_lifecycle = {
      procurement_id: detail.procurement.id,
      state: 'FAILED',
      network: 'preprod',
      script_address: 'addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0',
      locked_amount_tada: '5.000000',
      buyer_address: null,
      supplier_payee_address: null,
      lock_action_id: null,
      lock_tx_hash: null,
      lock_explorer_url: null,
      lock_utxo_ref: null,
      settlement_action_id: null,
      settlement_kind: null,
      settlement_tx_hash: null,
      settlement_explorer_url: null,
      confirmations: null,
      block_height: null,
      verified_on_chain: false,
      reconciled_at: null,
      failure_reason: 'ESCROW_LOCK transaction expired before on-chain confirmation.',
    };

    const html = renderToStaticMarkup(React.createElement(EscrowLifecycleTracker, { detail }));

    assert.ok(html.includes('role="alert"'));
    assert.ok(html.includes('Not yet confirmed on-chain'));
    assert.ok(html.includes('ESCROW_LOCK transaction expired before on-chain confirmation.'));
  });
});
