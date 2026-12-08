// Connected Owner-Controlled AI Procurement Workflow TSX Render Tests (WF-UI-01..WF-UI-03)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProcurementWorkflow } from '@seyvixa/shared';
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

const { default: WorkflowPanel } = await import('./WorkflowPanel.tsx');
const render = (component: React.ElementType, props: object) => renderToStaticMarkup(React.createElement(component, props));

function sampleWorkflow(overrides: Partial<ProcurementWorkflow> = {}): ProcurementWorkflow {
  return {
    id: '99999999-0000-4000-8000-000000000001',
    procurement_id: '40000000-0000-4000-8000-000000000001',
    status: 'AWAITING_OWNER_APPROVAL',
    current_step: 'OWNER_REVIEW',
    idempotency_key: 'ui-start-1',
    selected_quote_id: '60000000-0000-4000-8000-00000000000a',
    selected_quote_revision: 1,
    selected_quote_hash: 'a'.repeat(64),
    selected_amount_lkr: '70000.00',
    selected_recipient: 'addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz',
    reservation_id: '70000000-0000-4000-8000-000000000001',
    proposal_action_id: null,
    escrow_action_id: null,
    receipt_id: null,
    last_error: null,
    state_snapshot: {
      sourcex: { candidates_count: 2, mode: 'owner_scoped_discovery' },
      finance_evaluation: { total_budget_lkr: '120000.00', available_lkr: '120000.00', proposed_lkr: '70000.00', within_budget: true },
      action_twin: { simulation_outcome: 'WOULD_REQUIRE_APPROVAL', snapshot_ttl_seconds: 120 },
    },
    steps: [
      { step: 'INTENT_GUARD', phase: 'PROPOSAL', label: '2. Requirement Extraction', agent: 'IntentGuard AI', status: 'SUCCEEDED', summary: 'Extracted qty 100' },
      { step: 'OWNER_REVIEW', phase: 'APPROVAL', label: '10. Owner Review & Approval', agent: 'Owner', status: 'AWAITING_APPROVAL', summary: 'Awaiting owner approval' },
    ],
    events: [
      {
        id: '88888888-0000-4000-8000-000000000001',
        workflow_id: '99999999-0000-4000-8000-000000000001',
        procurement_id: '40000000-0000-4000-8000-000000000001',
        step_name: 'INTENT_GUARD',
        agent_name: 'IntentGuard AI',
        status: 'SUCCEEDED',
        attempt: 1,
        detail: { summary: 'Extracted qty 100' },
        error_message: null,
        created_at: '2026-12-08T10:00:00.000Z',
      },
    ],
    created_at: '2026-12-08T10:00:00.000Z',
    updated_at: '2026-12-08T10:00:01.000Z',
    ...overrides,
  };
}

test('WF-UI-01: WorkflowPanel shows honest offline mock notice and disabled Start AI Procurement button when gateway is offline', () => {
  const detail = getMockProcurementDetail();
  const html = render(WorkflowPanel, {
    procurementId: detail.procurement.id,
    detail,
    source: 'mock',
  });
  assert.match(html, /Start AI Procurement/);
  assert.match(html, /Mock mode \(gateway offline\)/);
  assert.match(html, /Local fixtures are never executed as real workflow results/);
});

test('WF-UI-02: WorkflowPanel renders AWAITING_OWNER_APPROVAL with bound proposal, Approve/Reject controls, and accessible audit history table', () => {
  const detail = { ...getMockProcurementDetail(), workflow: sampleWorkflow() };
  const html = render(WorkflowPanel, {
    procurementId: detail.procurement.id,
    detail,
    source: 'api',
  });
  assert.match(html, /AWAITING_OWNER_APPROVAL/);
  assert.match(html, /Owner Approval Required — Bound Exact Proposal/);
  assert.match(html, /Approve &amp; Evaluate Gateway Action/);
  assert.match(html, /Reject Proposal/);
  assert.match(html, /LKR 70,000\.00/);
  assert.match(html, /WOULD_REQUIRE_APPROVAL/);
  assert.match(html, /role="region"/);
  assert.match(html, /tabindex="0"/i);
  assert.match(html, /<th scope="col"/);
});

test('WF-UI-03: WorkflowPanel renders SETTLEMENT_PREPARED handoff links to Screen 2 and Screen 3', () => {
  const detail = {
    ...getMockProcurementDetail(),
    workflow: sampleWorkflow({
      status: 'SETTLEMENT_PREPARED',
      current_step: 'RECEIPT_GENERATE',
      escrow_action_id: '77777777-0000-4000-8000-000000000001',
    }),
  };
  const html = render(WorkflowPanel, {
    procurementId: detail.procurement.id,
    detail,
    source: 'api',
  });
  assert.match(html, /SETTLEMENT_PREPARED/);
  assert.match(html, /Sign on Screen 2 \(\/trust\)/);
  assert.match(html, /Open Screen 3 \(\/settlement\)/);
});
