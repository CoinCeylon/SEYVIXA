// ActionTwin AI & Screen 2 live-fix real TSX render tests (AT-UI-01..AT-UI-05)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getMockProcurementDetail } from '../../lib/api.ts';
import {
  buildOfflineActionTwinPreview,
  containsForbiddenConversionClaim,
} from '../../lib/dv3-flows.ts';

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

const { default: ActionTwinPanel } = await import('./ActionTwinPanel.tsx');
const { default: ApprovalPanel } = await import('./ApprovalPanel.tsx');
const render = (component: React.ElementType, props: object) => renderToStaticMarkup(React.createElement(component, props));

test('AT-UI-01: ActionTwinPanel renders accessible baseline preview, checklist table, and persistent labels without conversion', () => {
  const detail = getMockProcurementDetail();
  const sim = buildOfflineActionTwinPreview({
    detail,
    request: {
      procurement_id: detail.procurement.id,
      action_type: 'ESCROW_LOCK',
      quote_id: detail.quotes[0]!.id,
      language: 'en',
    },
    evaluatedAtIso: new Date().toISOString(),
  });

  const html = render(ActionTwinPanel, {
    procurementId: detail.procurement.id,
    detail,
    selectedQuoteId: detail.quotes[0]!.id,
    isMockSource: false,
    initialSimulation: sim,
  });

  assert.match(html, /ActionTwin AI/);
  assert.match(html, /READ-ONLY SIMULATION/);
  assert.match(html, /WOULD REQUIRE OWNER APPROVAL/);
  assert.match(html, /Simulated LKR budget — not real money/);
  assert.match(html, /Cardano testnet — test ADA has no monetary value/);
  assert.match(html, /role="region"/);
  assert.match(html, /tabindex="0"/i);
  assert.match(html, /<th scope="col"/);
  assert.match(html, /<fieldset/);
  assert.match(html, /<legend/);
  assert.equal(containsForbiddenConversionClaim(html), false, 'Must never show forbidden LKR/tADA conversion');
  assert.doesNotMatch(html, /commitment_salt/i);
});

test('AT-UI-02: ActionTwinPanel renders hypothetical WOULD_DENY banner, STALE badge, and Tamil/Sinhala summaries', () => {
  const detail = getMockProcurementDetail();
  const taDenySim = {
    ...buildOfflineActionTwinPreview({
      detail,
      request: {
        procurement_id: detail.procurement.id,
        action_type: 'ESCROW_LOCK',
        quote_id: detail.quotes[1]!.id,
        language: 'ta',
        what_if: {
          amount_lkr: '90000.00',
          agent_grant_revoked: true,
        },
      },
      evaluatedAtIso: '2026-01-01T00:00:00.000Z',
    }),
    freshness_status: 'STALE' as const,
  };

  const taHtml = render(ActionTwinPanel, {
    procurementId: detail.procurement.id,
    detail,
    selectedQuoteId: detail.quotes[1]!.id,
    isMockSource: false,
    initialSimulation: taDenySim,
  });

  assert.match(taHtml, /HYPOTHETICAL PREVIEW — NOT SUBMITTED TO GATEWAY/);
  assert.match(taHtml, /WOULD DENY/);
  assert.match(taHtml, /GRANT_REVOKED/);
  assert.match(taHtml, /BUDGET_EXCEEDED/);
  assert.match(taHtml, /STALE SNAPSHOT/);
  assert.match(taHtml, /Owner Summary \(TA\)/);

  const siSim = buildOfflineActionTwinPreview({
    detail,
    request: {
      procurement_id: detail.procurement.id,
      action_type: 'PROPOSE_PURCHASE',
      quote_id: detail.quotes[0]!.id,
      language: 'si',
    },
    evaluatedAtIso: new Date().toISOString(),
  });
  const siHtml = render(ActionTwinPanel, {
    procurementId: detail.procurement.id,
    detail,
    selectedQuoteId: detail.quotes[0]!.id,
    isMockSource: false,
    initialSimulation: siSim,
  });
  assert.match(siHtml, /Owner Summary \(SI\)/);
  assert.match(siHtml, /WOULD ALLOW/);
});

test('AT-UI-03: ApprovalPanel in live un-evaluated mode hides MOCK ACTION FIXTURE and expired action.json, allows choosing non-first quote', () => {
  const detail = getMockProcurementDetail();
  const secondQuote = detail.quotes[1]!;

  const html = render(ApprovalPanel, {
    procurementId: '40000000-0000-4000-8000-000000000099',
    quotes: detail.quotes,
    quoteId: secondQuote.id,
    isMockSource: false,
    isLoading: false,
  });

  assert.doesNotMatch(html, /MOCK ACTION FIXTURE/);
  assert.doesNotMatch(html, /2026-04-20/);
  assert.doesNotMatch(html, /nonce-dv3-demo-001/);
  assert.match(html, /Live Quote Ready for Gateway Evaluation/);
  assert.match(html, /40000000-0000-4000-8000-000000000099/);
  assert.match(html, new RegExp(secondQuote.id));
  assert.match(html, /Evaluate ESCROW_LOCK from Quote/);
});

test('AT-UI-04: ApprovalPanel with live serverActionHash renders evaluated live action without MOCK ACTION FIXTURE', () => {
  const detail = getMockProcurementDetail();
  const liveHash = 'a'.repeat(64);

  const html = render(ApprovalPanel, {
    procurementId: detail.procurement.id,
    quotes: detail.quotes,
    quoteId: detail.quotes[1]!.id,
    initialActionId: '88888888-0000-4000-8000-000000000001',
    serverActionHash: liveHash,
    isMockSource: false,
    isLoading: false,
  });

  assert.doesNotMatch(html, /MOCK ACTION FIXTURE/);
  assert.doesNotMatch(html, /2026-04-20/);
  assert.match(html, /Live Gateway Evaluated Action Specification/);
  assert.match(html, new RegExp(liveHash));
});

test('AT-UI-05: ApprovalPanel preserves MOCK ACTION FIXTURE disclosure in explicit mock fallback mode', () => {
  const html = render(ApprovalPanel, {
    isMockSource: true,
    isLoading: false,
  });
  assert.match(html, /MOCK ACTION FIXTURE/);
});
