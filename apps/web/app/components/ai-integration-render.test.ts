// Final 6-AI UI Integration TSX Render Tests (AI-UI-01..AI-UI-04)
// Verifies dedicated QuoteShieldPanel honest states (mock, empty, unavailable, unsigned, verified, revoked/fraud),
// Screen 1 QuoteTable QuoteShield column, Screen 2 TrustArena 4-group visibility, and Screen 3 separate evidence mode.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QUOTE_SHIELD_EVIDENCE_LABEL, type QuoteShieldVerificationResult } from '@seyvixa/shared';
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

const { default: QuoteShieldPanel } = await import('./QuoteShieldPanel.tsx');
const { default: QuoteTable } = await import('./QuoteTable.tsx');
const { default: TrustArenaSummary } = await import('./TrustArenaSummary.tsx');
const render = (component: React.ElementType, props: object) => renderToStaticMarkup(React.createElement(component, props));

function sampleQuoteShield(overrides: Partial<QuoteShieldVerificationResult> = {}): QuoteShieldVerificationResult {
  return {
    quote_id: '60000000-0000-4000-8000-00000000000a',
    procurement_id: '40000000-0000-4000-8000-000000000001',
    supplier_id: '50000000-0000-4000-8000-00000000000a',
    revision_number: 2,
    quote_hash: 'a'.repeat(64),
    status: 'VERIFIED',
    risk_level: 'LOW',
    cryptographic_verified: true,
    signing_key_id: 'supkey_0123456789abcdef',
    signing_key_fingerprint: 'b'.repeat(64),
    signing_key_status: 'ACTIVE',
    payee_bound: true,
    arithmetic_valid: true,
    within_validity: true,
    prompt_injection_detected: false,
    price_anomaly_detected: false,
    reason_codes: ['QUOTE_SIGNATURE_VALID'],
    checks: [],
    fraud_signals: [],
    verified_at: '2026-12-07T10:00:00.000Z',
    evidence_label: QUOTE_SHIELD_EVIDENCE_LABEL,
    ...overrides,
  };
}

test('AI-UI-01: QuoteShieldPanel stays always visible and renders honest mock, empty, unavailable, unsigned, verified, and revoked states', () => {
  // 1. Mock state (must never fabricate VERIFIED)
  const mockHtml = render(QuoteShieldPanel, { authenticity: null, quotesCount: 3, source: 'mock', mode: 'selected' });
  assert.match(mockHtml, /Mock fixture mode — QuoteShield verification not executed/);
  assert.doesNotMatch(mockHtml, /VERIFIED Ed25519/);

  // 2. Empty state
  const emptyHtml = render(QuoteShieldPanel, { authenticity: [], quotesCount: 0, source: 'api', mode: 'selected' });
  assert.match(emptyHtml, /No supplier quotations recorded yet/);

  // 3. Unavailable state (live quotes exist, but no authenticity record returned)
  const unavailHtml = render(QuoteShieldPanel, {
    authenticity: [],
    quotesCount: 2,
    selectedQuoteId: '60000000-0000-4000-8000-00000000000a',
    source: 'api',
    mode: 'selected',
  });
  assert.match(unavailHtml, /QuoteShield evidence unavailable for selected quotation/);

  // 4. Unsigned state
  const unsignedHtml = render(QuoteShieldPanel, {
    authenticity: [
      sampleQuoteShield({
        status: 'UNSIGNED',
        risk_level: 'MEDIUM',
        cryptographic_verified: false,
        signing_key_id: null,
        signing_key_status: null,
        reason_codes: ['QUOTE_UNSIGNED'],
      }),
    ],
    quotesCount: 1,
    selectedQuoteId: '60000000-0000-4000-8000-00000000000a',
    source: 'api',
    mode: 'selected',
  });
  assert.match(unsignedHtml, /UNSIGNED/);
  assert.match(unsignedHtml, /Legacy unsigned quotation/);

  // 5. Verified Ed25519 state
  const verifiedHtml = render(QuoteShieldPanel, {
    authenticity: [sampleQuoteShield()],
    quotesCount: 1,
    selectedQuoteId: '60000000-0000-4000-8000-00000000000a',
    source: 'api',
    mode: 'selected',
  });
  assert.match(verifiedHtml, /VERIFIED Ed25519/);
  assert.match(verifiedHtml, /supkey_0123456789abcdef/);
  assert.match(verifiedHtml, /rev #2/);
  assert.match(verifiedHtml, /Payee: BOUND/);
  assert.match(verifiedHtml, /Math: EXACT/);

  // 6. Revoked key + fraud alert
  const revokedHtml = render(QuoteShieldPanel, {
    authenticity: [
      sampleQuoteShield({
        status: 'REVOKED_KEY',
        risk_level: 'CRITICAL',
        cryptographic_verified: false,
        signing_key_status: 'REVOKED',
        reason_codes: ['QUOTE_SIGNING_KEY_REVOKED'],
        fraud_signals: [
          {
            code: 'QUOTE_SIGNING_KEY_REVOKED',
            severity: 'CRITICAL',
            message: 'Supplier signing key has been revoked.',
          },
        ],
      }),
    ],
    quotesCount: 1,
    selectedQuoteId: '60000000-0000-4000-8000-00000000000a',
    source: 'api',
    mode: 'selected',
  });
  assert.match(revokedHtml, /REVOKED_KEY/);
  assert.match(revokedHtml, /role="alert"/);
  assert.match(revokedHtml, /QUOTE_SIGNING_KEY_REVOKED/);
});

test('AI-UI-02: Screen 1 QuoteTable renders accessible QuoteShield Authenticity column for live and mock sources', () => {
  const detail = getMockProcurementDetail();
  const liveHtml = render(QuoteTable, {
    quotes: detail.quotes,
    quoteAuthenticity: [
      sampleQuoteShield({ quote_id: detail.quotes[0]!.id, status: 'VERIFIED' }),
      sampleQuoteShield({ quote_id: detail.quotes[1]!.id, status: 'UNSIGNED', risk_level: 'MEDIUM', cryptographic_verified: false }),
    ],
    source: 'api',
  });

  assert.match(liveHtml, /role="region"/);
  assert.match(liveHtml, /tabindex="0"/i);
  assert.match(liveHtml, /<th scope="col"[^>]*>QuoteShield Authenticity<\/th>/);
  assert.match(liveHtml, /VERIFIED Ed25519/);
  assert.match(liveHtml, /UNSIGNED/);
  assert.match(liveHtml, /Unavailable/);

  const mockHtml = render(QuoteTable, { quotes: detail.quotes, source: 'mock' });
  assert.match(mockHtml, /Mock \(Unverified\)/);
  assert.doesNotMatch(mockHtml, /VERIFIED Ed25519/);
});

test('AI-UI-03: Screen 2 TrustArenaSummary displays all four implemented benchmark groups', () => {
  const detail = getMockProcurementDetail();
  const html = render(TrustArenaSummary, { detail, source: 'api' });

  assert.match(html, /1\. Core Adversarial Suite/);
  assert.match(html, /2\. SourceX Discovery Suite/);
  assert.match(html, /3\. ActionTwin Simulation Suite \(actiontwin-arena-v1\.0\.0\)/);
  assert.match(html, /4\. QuoteShield Cryptographic &amp; Fraud Suite \(quoteshield-arena-v1\.0\.0\)/);
  assert.match(html, /0 side effects/);
  assert.match(html, /0% downgrade bypass/);
});

test('AI-UI-04: Screen 3 QuoteShieldPanel evidence mode renders separate quotation authenticity evidence alongside receipt.v0', () => {
  const html = render(QuoteShieldPanel, {
    authenticity: [
      sampleQuoteShield({ quote_id: '60000000-0000-4000-8000-00000000000a', revision_number: 1, status: 'VERIFIED' }),
      sampleQuoteShield({ quote_id: '60000000-0000-4000-8000-00000000000b', revision_number: 1, status: 'UNSIGNED', cryptographic_verified: false }),
    ],
    quotesCount: 2,
    source: 'api',
    mode: 'evidence',
  });

  assert.match(html, /QuoteShield AI — Separate Quotation Authenticity Evidence/);
  assert.match(html, /separate from receipt\.v0/);
  assert.match(html, /VERIFIED Ed25519/);
  assert.match(html, /UNSIGNED/);
});
