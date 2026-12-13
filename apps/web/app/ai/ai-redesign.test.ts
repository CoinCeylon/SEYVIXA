// Phase 5 — Comprehensive Automated Tests for AI Intelligence Modules Product Redesign
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NAV_GROUPS,
  canAccessPath,
  findNavItemForPath,
  getVisibleNavGroups,
} from '../../lib/navigation.ts';
import { deriveQuoteShieldVerdict } from '../../lib/quoteshield-verdict.ts';
import type {
  ActionTwinSimulationResult,
  QuoteShieldVerificationResult,
  SourceXSearchRun,
} from '@seyvixa/shared';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/link') return next('next/link.js', context);
    if (specifier === 'next/navigation') {
      return {
        url: 'data:text/javascript,' + encodeURIComponent(
          `export function usePathname() { return '/ai'; }
           export function useRouter() { return { push() {}, replace() {}, refresh() {} }; }
           export function useSearchParams() { return new URLSearchParams(); }`
        ),
        shortCircuit: true,
      };
    }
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

const webRoot = fileURLToPath(new URL('../..', import.meta.url));

const {
  default: DataProvenanceBadge,
  deriveProvenanceFromActionTwin,
  deriveProvenanceFromSourceXRun,
  formatCacheAge,
} = await import('../components/ui/DataProvenanceBadge.tsx');
const { NotConnectedPage } = await import('../components/ui/Primitives.tsx');
const { default: AiOverviewPage } = await import('./page.tsx');
const { default: SourceXModulePage } = await import('./sourcex/page.tsx');
const { default: ActionTwinModulePage } = await import('./actiontwin/page.tsx');
const { default: QuoteShieldModulePage } = await import('./quoteshield/page.tsx');
const { default: IntentGuardModulePage } = await import('./intentguard/page.tsx');
const { default: TrustRagModulePage } = await import('./trustrag/page.tsx');
const { default: TrustArenaModulePage } = await import('./trustarena/page.tsx');

const render = (component: React.ElementType, props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(React.createElement(component, props));

test('NAV-01: 2 workflow-first navigation groups exist (6 primary + collapsed Advanced/Evidence) and every href maps to a real App Router page.tsx (zero dead links)', () => {
  assert.equal(NAV_GROUPS.length, 2);
  assert.equal(NAV_GROUPS[0].id, 'primary_workflow');
  assert.equal(NAV_GROUPS[0].defaultOpen, true);
  assert.equal(NAV_GROUPS[0].items.length, 6);
  assert.equal(NAV_GROUPS[1].id, 'advanced_evidence');
  assert.equal(NAV_GROUPS[1].defaultOpen, false);

  const allItems = NAV_GROUPS.flatMap((g) => g.items);
  assert.ok(allItems.length >= 25, `Expected at least 25 nav items, got ${allItems.length}`);

  for (const item of allItems) {
    const segments = item.href.replace(/^\/+/, '').split('/').filter(Boolean);
    const pagePath = join(webRoot, 'app', ...segments, 'page.tsx');
    assert.ok(
      existsSync(pagePath),
      `Dead navigation link detected: ${item.href} (${item.label}) missing ${pagePath}`,
    );
  }
});

test('NAV-02: Role visibility & route guard helpers enforce owner access without fake roles', () => {
  assert.equal(getVisibleNavGroups(null).length, 0);
  const ownerGroups = getVisibleNavGroups('owner');
  assert.equal(ownerGroups.length, 2);

  assert.equal(canAccessPath('/', null), true);
  assert.equal(canAccessPath('/login', null), true);
  assert.equal(canAccessPath('/forbidden', null), true);
  assert.equal(canAccessPath('/ai/sourcex', null), false);
  assert.equal(canAccessPath('/ai/sourcex', 'owner'), true);
  assert.equal(canAccessPath('/non-existent-route', null), true); // lets Next.js render 404

  const match = findNavItemForPath('/ai/quoteshield');
  assert.equal(match?.item.id, 'quoteshield');
  assert.equal(match?.item.label, 'Fraud check');
  assert.equal(match?.item.subtitle, 'QuoteShield AI');
  assert.equal(match?.group.id, 'advanced_evidence');
});

test('PROV-01: DataProvenanceBadge renders all 6 required provenance states and cache age', () => {
  const states = [
    'LIVE AI',
    'DETERMINISTIC FALLBACK',
    'SIMULATED',
    'CACHED',
    'FAILED',
    'UNAVAILABLE',
  ] as const;

  for (const state of states) {
    const html = render(DataProvenanceBadge, {
      state,
      timestamp: '2026-12-01T19:50:20.162Z',
      reason: state === 'FAILED' ? 'Upstream timeout' : undefined,
      variant: state === 'FAILED' ? 'banner' : 'badge',
    });
    assert.ok(html.includes(state), `Badge output must include state label ${state}`);
  }

  assert.match(formatCacheAge('2020-01-01T00:00:00.000Z') ?? '', /\d+d ago/);
  assert.equal(formatCacheAge('not-a-date'), null);
});

test('PROV-02: SourceX and ActionTwin provenance derivation helpers never hardcode LIVE AI', () => {
  assert.equal(deriveProvenanceFromSourceXRun(null).state, 'UNAVAILABLE');
  assert.equal(deriveProvenanceFromActionTwin(null).state, 'UNAVAILABLE');

  const failedRun = {
    id: 'r1',
    status: 'FAILED',
    source_mode: 'unavailable',
    failure_reason: 'SERPER_TIMEOUT',
    created_at: '2026-12-08T10:00:00Z',
    candidates: [],
  } as unknown as SourceXSearchRun;
  const failedProv = deriveProvenanceFromSourceXRun(failedRun);
  assert.equal(failedProv.state, 'FAILED');
  assert.match(failedProv.reason ?? '', /SERPER_TIMEOUT/);

  const cachedRun = {
    id: 'r2',
    status: 'SUCCEEDED',
    source_mode: 'serper_cached',
    created_at: '2026-12-08T10:00:00Z',
    candidates: [],
  } as unknown as SourceXSearchRun;
  assert.equal(deriveProvenanceFromSourceXRun(cachedRun).state, 'CACHED');

  const liveRun = {
    ...cachedRun,
    source_mode: 'serper_live',
  } as unknown as SourceXSearchRun;
  assert.equal(deriveProvenanceFromSourceXRun(liveRun).state, 'LIVE AI');

  const sim = {
    simulation_id: 's1',
    evaluated_at: '2026-12-08T10:00:00Z',
  } as unknown as ActionTwinSimulationResult;
  assert.equal(deriveProvenanceFromActionTwin(sim).state, 'SIMULATED');
});

test('QS-01: deriveQuoteShieldVerdict maps strictly to Verified, Suspicious, Invalid, Unverified from API fields', () => {
  const base = {
    quote_id: 'q1',
    status: 'VERIFIED',
    risk_level: 'LOW',
    revision_number: 1,
    verified_at: '2026-12-08T10:00:00Z',
    prompt_injection_detected: false,
    fraud_signals: [],
    reason_codes: [],
  } as unknown as QuoteShieldVerificationResult;

  assert.equal(deriveQuoteShieldVerdict(base).verdict, 'Verified');
  assert.equal(
    deriveQuoteShieldVerdict({ ...base, status: 'FAILED' }).verdict,
    'Invalid',
  );
  assert.equal(
    deriveQuoteShieldVerdict({ ...base, status: 'REVOKED_KEY' }).verdict,
    'Invalid',
  );
  assert.equal(
    deriveQuoteShieldVerdict({ ...base, prompt_injection_detected: true }).verdict,
    'Suspicious',
  );
  assert.equal(
    deriveQuoteShieldVerdict({
      ...base,
      fraud_signals: [{ code: 'PRICE_ANOMALY', severity: 'HIGH', detail: 'Outlier' }],
    } as unknown as QuoteShieldVerificationResult).verdict,
    'Suspicious',
  );
  assert.equal(
    deriveQuoteShieldVerdict({ ...base, status: 'UNSIGNED' }).verdict,
    'Unverified',
  );
});

test('SEC-01: ActionTwin AI NEVER imports or invokes /api/actions/execute or approval/settlement endpoints', () => {
  const actionTwinFiles = [
    join(webRoot, 'app', 'ai', 'actiontwin', 'page.tsx'),
    join(webRoot, 'app', 'components', 'ActionTwinPanel.tsx'),
  ];
  for (const filePath of actionTwinFiles) {
    const src = readFileSync(filePath, 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!src.includes('/api/actions/execute'), `${filePath} must NEVER call /api/actions/execute`);
    assert.ok(!src.includes('executeAction'), `${filePath} must NEVER reference executeAction`);
    assert.ok(!src.includes('sva_'), `${filePath} must NEVER contain sva_ agent tokens`);
  }
});

test('SEC-02: Zero sva_ tokens and zero services/agents imports anywhere in apps/web source', () => {
  const dirs = [join(webRoot, 'app'), join(webRoot, 'lib')];
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        out.push(...walk(full));
      } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.test.ts')) {
        out.push(full);
      }
    }
    return out;
  };

  for (const dir of dirs) {
    for (const file of walk(dir)) {
      const content = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
      assert.ok(
        !/\bsva_(?!session\b)[A-Za-z0-9_-]+/.test(content),
        `Forbidden sva_ agent token literal in ${file}`,
      );
      assert.ok(
        !/\b(?:import|from|require)\b[^\n]*services\/agents/.test(content),
        `Forbidden services/agents import in browser file ${file}`,
      );
    }
  }
});

test('UI-01: AI Overview and all 6 AI module pages render cleanly via SSR with truthful badges & banners', () => {
  const overviewHtml = render(AiOverviewPage);
  assert.ok(overviewHtml.includes('AI Intelligence Overview'));
  assert.ok(overviewHtml.includes('Active Procurement'));

  const sourcexHtml = render(SourceXModulePage);
  assert.ok(sourcexHtml.includes('SourceX AI'));

  const actionTwinHtml = render(ActionTwinModulePage);
  assert.ok(actionTwinHtml.includes('ActionTwin AI'));
  assert.ok(actionTwinHtml.includes('SIMULATED — NOT EXECUTED'));

  const quoteShieldHtml = render(QuoteShieldModulePage);
  assert.ok(quoteShieldHtml.includes('QuoteShield AI'));

  const intentGuardHtml = render(IntentGuardModulePage);
  assert.ok(intentGuardHtml.includes('IntentGuard AI'));

  const trustRagHtml = render(TrustRagModulePage);
  assert.ok(trustRagHtml.includes('TrustRAG'));

  const trustArenaHtml = render(TrustArenaModulePage);
  assert.ok(trustArenaHtml.includes('TrustArena'));
  assert.ok(trustArenaHtml.includes('TEST HARNESS — NOT AN AUTONOMOUS AGENT'));
  assert.ok(trustArenaHtml.includes('CACHED'));

  const notConnectedHtml = render(NotConnectedPage, {
    title: 'Settings',
    group: 'Management',
    description: 'Not connected yet.',
  });
  assert.ok(notConnectedHtml.includes('UNAVAILABLE'));
  assert.ok(notConnectedHtml.includes('Settings'));
});
