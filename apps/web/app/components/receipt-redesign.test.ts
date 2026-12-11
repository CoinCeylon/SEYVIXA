// Digital Receipts Redesign — Unit, State, Midnight Honesty, BigInt Money, XSS Escape & WCAG AA Contrast Tests
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildPreprodTxExplorerUrl,
  fingerprintToVisualStrip,
  formatLovelaceToAda,
  groupFingerprintHex,
  isMidnightSimulatedFromReport,
  middleTruncate,
  presentVerificationCheck,
} from '../../lib/receipt-format.ts';
import type { VerifyReceiptApiResponse } from '../../lib/dv3-flows.ts';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) {
      return { url: new URL(specifier, context.parentURL).href, shortCircuit: true };
    }
    try {
      return next(specifier, context);
    } catch (error) {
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
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (url.endsWith('.json')) {
      return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}`, shortCircuit: true };
    }
    if (url.endsWith('.tsx')) {
      return {
        format: 'module',
        source: swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
          filename: fileURLToPath(url),
          jsc: { target: 'es2022', parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } },
          module: { type: 'es6' },
        }).code,
        shortCircuit: true,
      };
    }
    return next(url, context);
  },
});

const { default: ReceiptCard } = await import('./ReceiptCard.tsx');

// WCAG 2.1 exact relative luminance contrast ratio calculator
function wcagContrastRatio(fgHex: string, bgHex: string): number {
  const lum = (hex: string) => {
    const clean = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => {
      const c = Number.parseInt(clean.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const l1 = lum(fgHex);
  const l2 = lum(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const VERIFIED_SIMULATED_REPORT: VerifyReceiptApiResponse = {
  receipt_id: 'e0f9780f-5892-4cbe-8620-45f583534d96',
  verdict: 'VERIFIED',
  view: 'verification',
  fallback_label: null,
  midnight_note:
    "Midnight verification rests on SEYVIXA's signature (independent Midnight proof check is not implemented; issuer is simulated).",
  checks: [
    { check: 1, name: 'Signature', status: 'pass', message: 'Pinned Ed25519 key (3a21702b80f00a29), receipt.v0 schema, and signature verified.' },
    { check: 2, name: 'Owner approval', status: 'pass', message: 'Owner COSE_Sign1 approval and owner_key_hash === datum.buyer verified.' },
    { check: 3, name: 'Escrow lock', status: 'pass', message: 'Lock tx confirmed on preprod.' },
    { check: 4, name: 'Action commitment', status: 'pass', message: 'Recomputed salted action_commitment matches on-chain inline datum.' },
    { check: 5, name: 'Settlement', status: 'pass', message: 'Release tx confirmed, spends escrow_utxo_ref, pays supplier >= locked_lovelace.' },
    { check: 6, name: 'Midnight', status: 'pass', message: "Midnight verification rests on SEYVIXA's signature (independent Midnight proof check is not implemented; issuer is simulated)." },
  ],
  verification_receipt: {
    schema_version: 'receipt.v0',
    view: 'verification',
    receipt_id: 'e0f9780f-5892-4cbe-8620-45f583534d96',
    created_at: '2026-12-11T16:00:00.000Z',
    kid: '3a21702b80f00a29',
    procurement_id: '71d240b2-555e-4f12-bf43-b1056d50cc9f',
    chain: {
      network: 'preprod',
      escrow_utxo_ref: `${'a'.repeat(64)}#0`,
      lock_tx_id: 'a'.repeat(64),
      locked_lovelace: 10000000,
      outcome: 'released',
      release_tx_id: 'b'.repeat(64),
    },
  },
};

const TAMPERED_REPORT: VerifyReceiptApiResponse = {
  ...VERIFIED_SIMULATED_REPORT,
  verdict: 'REJECTED',
  checks: [
    { check: 1, name: 'Signature', status: 'fail', message: 'Ed25519 receipt signature verification failed (tampered receipt payload).' },
    { check: 2, name: 'Owner approval', status: 'unverifiable', message: 'Skipped after Check 1 failure.' },
  ],
};

describe('Digital Receipts Redesign — Formatters, Honesty Rules, States & WCAG AA', () => {
  it('formats lovelace to ADA with exact BigInt math (zero, standard, and > MAX_SAFE_INTEGER)', () => {
    assert.equal(formatLovelaceToAda(0n), '0.00');
    assert.equal(formatLovelaceToAda(10_000_000n), '10.00');
    assert.equal(formatLovelaceToAda(10_123_456), '10.123456');
    assert.equal(formatLovelaceToAda('9007199254740993123456'), '9,007,199,254,740,993.123456');
    assert.throws(() => formatLovelaceToAda('10.5'));
  });

  it('middle-truncates long IDs, groups fingerprints, builds visual strips, and validates Preprod explorer URLs', () => {
    assert.equal(middleTruncate('e0f9780f-5892-4cbe-8620-45f583534d96', 8, 8), 'e0f9780f…83534d96');
    assert.equal(middleTruncate('short', 8, 8), 'short');
    assert.equal(groupFingerprintHex('3a21702b80f00a29').split(' ').length, 4);
    assert.equal(fingerprintToVisualStrip('3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba').length, 16);
    assert.equal(
      buildPreprodTxExplorerUrl('a'.repeat(64)),
      `https://preprod.cardanoscan.io/transaction/${'a'.repeat(64)}`,
    );
    assert.equal(buildPreprodTxExplorerUrl('javascript:alert(1)'), null);
  });

  it('NEVER renders Level 1 or an unqualified green PASS for Check 6 when Midnight is simulated', () => {
    assert.equal(isMidnightSimulatedFromReport(VERIFIED_SIMULATED_REPORT), true);
    const c6 = presentVerificationCheck(VERIFIED_SIMULATED_REPORT.checks[5]!, true);
    assert.equal(c6.badge, 'SIMULATED');
    assert.notEqual(c6.badge, 'PASS');

    const html = renderToStaticMarkup(
      React.createElement(ReceiptCard, {
        receipt: { receipt_id: VERIFIED_SIMULATED_REPORT.receipt_id, verified: false, tampered: false, key_fingerprint: '' },
        isMockData: false,
        initialVerifyReport: VERIFIED_SIMULATED_REPORT,
      }),
    );
    assert.match(html, /Signature and chain checks verified · Midnight check simulated/);
    assert.match(html, /SIMULATED · NOT INDEPENDENTLY VERIFIED/);
    assert.match(html, /MIDNIGHT: SIMULATED/);
    assert.match(html, /₳ 10\.00/);
    assert.match(html, /Cardano testnet — test ADA has no monetary value/);
    assert.match(html, /Simulated LKR — not real money/);
    assert.match(html, /Run this yourself; the UI did not run it/);
    assert.doesNotMatch(html, /Level 1/);
  });

  it('renders INVALID / tampered state with first failing check auto-expanded and escapes hostile strings', () => {
    const hostileReport: VerifyReceiptApiResponse = {
      ...TAMPERED_REPORT,
      midnight_note: '<script>alert("xss")</script> Midnight simulated',
      checks: [
        { check: 1, name: 'Signature', status: 'fail', message: '<img src=x onerror=alert(1)> signature failed' },
      ],
    };
    const html = renderToStaticMarkup(
      React.createElement(ReceiptCard, {
        receipt: { receipt_id: hostileReport.receipt_id, verified: false, tampered: true, key_fingerprint: '' },
        isMockData: false,
        initialVerifyReport: hostileReport,
      }),
    );
    assert.match(html, /INVALID/);
    assert.match(html, /Failed at Check 1: Receipt signature/);
    // Auto-expanded technical detail shows escaped text, never raw script/img tags
    assert.doesNotMatch(html, /<script>alert/);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;script&gt;alert/);
  });

  it('renders API error state with safe alert banner and Retry action', () => {
    const html = renderToStaticMarkup(
      React.createElement(ReceiptCard, {
        receipt: { receipt_id: 'e0f9780f-5892-4cbe-8620-45f583534d96', verified: false, tampered: false, key_fingerprint: '' },
        isMockData: false,
        initialVerifyError: { code: 'GATEWAY_TIMEOUT', message: 'Gateway did not respond in time.' },
      }),
    );
    assert.match(html, /role="alert"/);
    assert.match(html, /GATEWAY_TIMEOUT/);
    assert.match(html, /Retry/);
  });

  it('passes WCAG AA (>= 4.5:1) contrast on every receipt paper, brand purple & dark-mode tint pairing', () => {
    const pairs: readonly [string, string, string][] = [
      ['White on brand purple (#61308C)', '#FFFFFF', '#61308C'],
      ['Charcoal ink on warm paper', '#111111', '#FCFBF8'],
      ['Muted ink on warm paper', '#524D46', '#FCFBF8'],
      ['Brand purple on warm paper', '#61308C', '#FCFBF8'],
      ['Dark-mode purple text tint on dark surface', '#C69EEB', '#1B1B1E'],
      ['Verified emerald ink on emerald bg', '#166534', '#ECFDF5'],
      ['Simulated amber ink on amber bg', '#92400E', '#FFFBEB'],
      ['Invalid red ink on red bg', '#B91C1C', '#FEF2F2'],
    ];
    for (const [label, fg, bg] of pairs) {
      const ratio = wcagContrastRatio(fg, bg);
      assert.ok(ratio >= 4.5, `${label} failed WCAG AA: ${ratio.toFixed(2)}:1 < 4.5:1`);
    }
  });
});
