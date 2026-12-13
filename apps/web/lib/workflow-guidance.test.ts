import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ProcurementDetailResponse } from '@seyvixa/shared';
import { deriveWorkflowGuidance } from './workflow-guidance.ts';

function baseDetail(overrides: Partial<ProcurementDetailResponse> = {}): ProcurementDetailResponse {
  return {
    procurement: {
      id: '40000000-0000-4000-8000-000000000001',
      owner_id: '10000000-0000-4000-8000-000000000001',
      description: '100 eco hotel guest kits',
      budget: '120000.00',
      status: 'OPEN',
      created_at: '2026-12-01T10:00:00.000Z',
    },
    quotes: [],
    permissions: [],
    decision_log: [],
    budget: { stub: true, message: 'Budget unavailable' },
    actions: [],
    settlements: [],
    receipt_id: null,
    midnight_verifications: [],
    quote_authenticity: [],
    ...overrides,
  } as unknown as ProcurementDetailResponse;
}

describe('deriveWorkflowGuidance', () => {
  it('returns honest empty states when no procurement is loaded', () => {
    const res = deriveWorkflowGuidance(null, null);
    assert.equal(res.steps.length, 5);
    assert.ok(res.steps.every((s) => s.state === 'empty'));
    assert.equal(res.nextAction.href, '/workspace');
    assert.equal(res.isMockOrCached, true);
  });

  it('highlights pending approvals as the single primary next action', () => {
    const detail = baseDetail({
      quotes: [{ id: 'q1' }, { id: 'q2' }] as unknown as ProcurementDetailResponse['quotes'],
      actions: [
        { id: 'a1', action_type: 'ESCROW_LOCK', status: 'PENDING_APPROVAL', external_ref: null },
        { id: 'a2', action_type: 'ESCROW_LOCK', status: 'PENDING_APPROVAL', external_ref: null },
      ] as unknown as ProcurementDetailResponse['actions'],
    });
    const res = deriveWorkflowGuidance(detail, 'api');
    assert.equal(res.isMockOrCached, false);
    assert.equal(res.nextAction.title, '2 approvals waiting');
    assert.equal(res.nextAction.href, '/approvals');
    assert.equal(res.steps[2].statusLabel, '2 waiting');
    assert.equal(res.steps[2].state, 'current');
  });

  it('never fakes Level 1 for Midnight Level 2 simulated verifications', () => {
    const detail = baseDetail({
      quotes: [{ id: 'q1' }] as unknown as ProcurementDetailResponse['quotes'],
      midnight_verifications: [
        {
          id: 'm1',
          supplier_id: 's1',
          valid: true,
          verification_level: 2,
          verification_level_label: 'Level 2 — Simulated',
          credential_issuer: 'demo-issuer',
          verified_at: '2026-12-10T10:00:00.000Z',
          challenge_nonce: 'abc',
        },
      ] as unknown as ProcurementDetailResponse['midnight_verifications'],
    });
    const res = deriveWorkflowGuidance(detail, 'api');
    assert.equal(res.steps[1].statusLabel, 'Simulated (Level 2)');
    assert.equal(res.steps[1].state, 'attention');
  });

  it('never claims a stored receipt is verified before verification runs', () => {
    const detail = baseDetail({
      receipt_id: 'r-1234',
      settlements: [
        { id: 's1', kind: 'ESCROW_RELEASE', status: 'CONFIRMED', chain: 'cardano', network: 'preprod', tx_hash: 'a'.repeat(64) },
      ] as unknown as ProcurementDetailResponse['settlements'],
    });
    const res = deriveWorkflowGuidance(detail, 'api');
    assert.equal(res.steps[3].statusLabel, 'Released (testnet)');
    assert.equal(res.steps[4].statusLabel, 'Ready to verify');
    assert.ok(!res.steps[4].statusLabel.toLowerCase().includes('verified'));
    assert.equal(res.nextAction.href, '/blockchain/receipts');
  });
});
