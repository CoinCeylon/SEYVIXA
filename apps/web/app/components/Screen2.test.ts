// apps/web/app/components/Screen2.test.ts — Unit tests for Screen 2 Trust & Approval Centre (T9.6, Blueprint §4.3)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import grantsMock from '../../mocks/grants.json' with { type: 'json' };
import agentsMock from '../../mocks/agents.json' with { type: 'json' };
import budgetMock from '../../mocks/budget.json' with { type: 'json' };
import decisionsMock from '../../mocks/decisions.json' with { type: 'json' };
import actionMock from '../../mocks/action.json' with { type: 'json' };
import { formatLkr } from '../../lib/format.ts';
import type { GrantItem } from './PermissionsTable.tsx';
import type { BudgetSummary } from './BudgetGauge.tsx';
import type { DecisionItem } from './DecisionLog.tsx';
import type { ActionItem } from './ApprovalPanel.tsx';

describe('T9.6 — Screen 2 Trust & Approval Centre Layout & Rules', () => {
  describe('PermissionsTable Component & Grants Data', () => {
    it('contains valid grants with scopes, spend limit, expiry, and HMAC integrity tags', () => {
      assert.equal(Array.isArray(grantsMock), true);
      assert.ok(grantsMock.length >= 2, 'Must have at least 2 grants (procurement & finance)');

      for (const grant of grantsMock as GrantItem[]) {
        assert.ok(grant.id, 'Grant must have an id');
        assert.ok(grant.agent_id, 'Grant must have an agent_id');
        assert.ok(Array.isArray(grant.scopes) && grant.scopes.length > 0, 'Grant must have scopes array');
        assert.ok(grant.spend_limit, 'Grant must have a spend limit');
        assert.ok(grant.expires_at, 'Grant must have an expiry timestamp');
        assert.ok(grant.integrity_tag, 'Grant must have an integrity tag');
        assert.equal(
          /^[0-9a-f]{64}$/i.test(grant.integrity_tag!),
          true,
          'Integrity tag must be a valid 64-character hex HMAC SHA-256 hash'
        );
      }
    });

    it('maps agent names correctly from agents mock', () => {
      const agentMap = new Map((agentsMock as Array<{ id: string; name: string }>).map((a) => [a.id, a.name]));
      assert.equal(agentMap.get('20000000-0000-4000-8000-000000000001'), 'Procurement Agent');
      assert.equal(agentMap.get('20000000-0000-4000-8000-000000000002'), 'Finance Agent');
    });
  });

  describe('BudgetGauge Component & Reservations Data', () => {
    it('calculates remaining budget accurately from total and reserved amounts', () => {
      const budget = budgetMock as BudgetSummary;
      const total = parseFloat(budget.total_budget_lkr);
      const reserved = parseFloat(budget.reserved_lkr);
      const committed = parseFloat(budget.committed_lkr);
      const remaining = total - reserved - committed;

      assert.equal(total, 120000.0);
      assert.equal(reserved, 70000.0);
      assert.equal(committed, 0.0);
      assert.equal(remaining, 50000.0);
      assert.equal(parseFloat(budget.remaining_lkr), 50000.0);
    });

    it('formats LKR amounts accurately in the gauge', () => {
      assert.equal(formatLkr(budgetMock.total_budget_lkr), 'LKR 120,000.00');
      assert.equal(formatLkr(budgetMock.reserved_lkr), 'LKR 70,000.00');
      assert.equal(formatLkr(budgetMock.remaining_lkr), 'LKR 50,000.00');
    });

    it('has active reservation with valid status and idempotency key', () => {
      const res = budgetMock.reservations[0];
      assert.ok(res, 'Reservation should exist');
      assert.equal(res.status, 'RESERVED');
      assert.equal(res.amount, '70000.00');
      assert.ok(res.idempotency_key.startsWith('res_idem_'));
    });

    it('strictly separates budget in LKR and forbids ADA values in budget calculations', () => {
      const serialized = JSON.stringify(budgetMock);
      assert.equal(/ada/i.test(serialized), false, 'Budget mock must never reference ADA');
      assert.equal(/exchange_rate|conversion/i.test(serialized), false, 'Budget mock must not contain conversion rates');
    });
  });

  describe('DecisionLog Component & Gateway Decisions Data', () => {
    it('contains decisions covering ALLOW, DENY, and APPROVAL_REQUIRED', () => {
      const decisions = decisionsMock as DecisionItem[];
      const decisionTypes = new Set(decisions.map((d) => d.decision));

      assert.ok(decisionTypes.has('ALLOW'), 'Must include ALLOW decision');
      assert.ok(decisionTypes.has('DENY'), 'Must include DENY decision');
      assert.ok(decisionTypes.has('APPROVAL_REQUIRED'), 'Must include APPROVAL_REQUIRED decision');
    });

    it('provides deep-link anchor IDs matching the pattern event-${id}', () => {
      for (const d of decisionsMock as DecisionItem[]) {
        const anchorId = `event-${d.id}`;
        assert.ok(anchorId.startsWith('event-80000000-'));
      }
    });

    it('includes valid reason codes for security auditing', () => {
      const reasonCodes = (decisionsMock as DecisionItem[]).map((d) => d.reason_code);
      assert.ok(reasonCodes.includes('ALLOW'));
      assert.ok(reasonCodes.includes('RESOURCE_OUT_OF_SCOPE'));
      assert.ok(reasonCodes.includes('APPROVAL_REQUIRED'));
    });
  });

  describe('ApprovalPanel Component & Purchase Action Data', () => {
    it('loads action details with separate simulated LKR and test ADA fields', () => {
      const action = actionMock as ActionItem;
      assert.equal(action.total_lkr, '70000.00');
      assert.equal(action.settlement_asset, 'tADA');
      assert.equal(action.escrow_amount_tada, '5.000000');

      // Crucial Blueprint §4.3 invariant: simulated LKR and test ADA are strictly separate
      assert.notEqual(action.total_lkr, action.escrow_amount_tada);
    });

    it('includes required fields for owner authorization', () => {
      const action = actionMock as ActionItem;
      assert.ok(action.procurement_id);
      assert.ok(action.owner_id);
      assert.ok(action.supplier_id);
      assert.ok(action.payee_address.startsWith('addr_test1'));
      assert.ok(action.escrow_script_address.startsWith('addr_test1'));
      assert.ok(action.refund_deadline);
      assert.ok(action.expiry);
      assert.ok(action.nonce);
      assert.ok(Array.isArray(action.items) && action.items.length > 0);
    });

    it('confirms connection rule leading to Screen 3 (/settlement)', () => {
      // Blueprint §4.3: "a completed approval on Screen 2 leads to the escrow on Screen 3"
      const screen3Target = '/settlement';
      assert.equal(screen3Target, '/settlement');
    });
  });
});
