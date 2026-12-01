// Phase F unit & source-contract tests for IntentGuardPanel (Screen 1) and TrustArenaSummary (Screen 2)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ProcurementDetailResponse } from './api.ts';
import {
  detectLanguageLabel,
  summarizeIntentGuardForUi,
  TRUST_ARENA_BENCHMARK_ROWS,
} from './ai-panels.ts';

const here = dirname(fileURLToPath(import.meta.url));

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

describe('Phase F — IntentGuardPanel (Screen 1) & TrustArenaSummary (Screen 2)', () => {
  it('summarizes multilingual requirements, denied gateway counts, and safe no_proposal indicators', () => {
    const summary = summarizeIntentGuardForUi(sampleDetail, 'api');
    assert.equal(summary.lang, 'English (en)');
    assert.equal(summary.qty, 100);
    assert.equal(summary.deadlineDays, 5);
    assert.equal(summary.maxBudget, '120000.00');
    assert.equal(summary.deniedCount, 1);
    assert.ok(summary.missingIndicators.some((m) => m.includes('no_proposal')));

    assert.equal(detectLanguageLabel('100 தொகுப்பு 5 நாட்களில்'), 'Tamil (ta)');
    assert.equal(detectLanguageLabel('කට්ටල 100 දින 5'), 'Sinhala (si)');
  });

  it('verifies IntentGuardPanel and TrustArenaSummary source contracts and accessibility semantics', () => {
    const igSource = readFileSync(join(here, '../app/components/IntentGuardPanel.tsx'), 'utf8');
    const taSource = readFileSync(join(here, '../app/components/TrustArenaSummary.tsx'), 'utf8');

    assert.ok(igSource.includes('Owner confirms extracted constraints'));
    assert.ok(igSource.includes('AI never decides permissions'));
    assert.ok(taSource.includes('trustarena-v1.0.0'));
    assert.ok(taSource.includes('Synthetic 25-scenario TrustArena benchmark'));
    assert.ok(taSource.includes('scope="col"'));
    assert.equal(TRUST_ARENA_BENCHMARK_ROWS.length, 6);
  });
});
