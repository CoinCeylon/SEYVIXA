// Midnight Verification Card TSX Render Tests (MN-UI-01..MN-UI-02)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MIDNIGHT_LEVEL_1_UI_LABEL,
  MIDNIGHT_LEVEL_2_UI_LABEL,
  type MidnightVerificationEvidence,
} from '@seyvixa/shared';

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
    if (url.endsWith('.json')) {
      return { format: 'json', source: readFileSync(fileURLToPath(url), 'utf8'), shortCircuit: true };
    }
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

const { default: MidnightCard } = await import('./MidnightCard.tsx');

const LEVEL_1_EVIDENCE: MidnightVerificationEvidence = {
  id: '77777777-7777-4777-8777-777777777771',
  procurement_id: '11111111-1111-4111-8111-111111111111',
  supplier_id: '22222222-2222-4222-8222-222222222221',
  supplier_name: 'Ceylon Eco Supplies',
  credential_issuer: 'SEYVIXA Demo Supplier Registry (simulated)',
  credential_expiry: '2027-06-01T00:00:00.000Z',
  verification_level: 1,
  verification_level_label: MIDNIGHT_LEVEL_1_UI_LABEL,
  verification_mode: 'midnight_preview_zk',
  preview_tx_hash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
  contract_address: '0200a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccdd',
  challenge_nonce: 'f'.repeat(64),
  verified_at: '2026-12-08T17:00:00.000Z',
  valid: true,
  failure_reason: null,
  verification_reference: 'midnight_preview_tx:a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
};

describe('MidnightCard real TSX rendering (MN-UI-01..MN-UI-02)', () => {
  it('MN-UI-01: renders LEVEL 1 — Midnight Preview verified with all required evidence fields', () => {
    const html = renderToStaticMarkup(
      React.createElement(MidnightCard, { evidence: LEVEL_1_EVIDENCE, isMockData: false }),
    );
    assert.ok(html.includes(MIDNIGHT_LEVEL_1_UI_LABEL));
    assert.ok(html.includes('Ceylon Eco Supplies'));
    assert.ok(html.includes(LEVEL_1_EVIDENCE.preview_tx_hash!));
    assert.ok(html.includes(LEVEL_1_EVIDENCE.contract_address!));
    assert.ok(html.includes('PROOF VERIFIED'));
    assert.ok(html.includes('VALID (Supplier is eligible'));
  });

  it('MN-UI-02: renders LEVEL 2 — Simulated verification and failure alert when rejected', () => {
    const failed: MidnightVerificationEvidence = {
      ...LEVEL_1_EVIDENCE,
      verification_level: 2,
      verification_level_label: MIDNIGHT_LEVEL_2_UI_LABEL,
      verification_mode: 'simulated_fallback',
      preview_tx_hash: null,
      contract_address: null,
      valid: false,
      failure_reason: 'Credential expired: expiry date is before verification date',
    };
    const html = renderToStaticMarkup(
      React.createElement(MidnightCard, { evidence: failed, isMockData: false }),
    );
    assert.ok(html.includes(MIDNIGHT_LEVEL_2_UI_LABEL));
    assert.ok(html.includes('VERIFICATION FAILED'));
    assert.ok(html.includes('role="alert"'));
    assert.ok(html.includes('Credential expired: expiry date is before verification date'));
  });
});
