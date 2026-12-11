import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { journeyForPath, NAV_ITEMS } from './journey.ts';

describe('journeyForPath', () => {
  it('maps each of the three screens to its stage', () => {
    assert.equal(journeyForPath('/workspace')?.stage, 'Request');
    assert.equal(journeyForPath('/trust')?.stage, 'Approval');
    assert.equal(journeyForPath('/settlement')?.stage, 'Escrow');
  });
  it('maps all sidebar sub-routes to their corresponding 6-step workflow stage', () => {
    assert.equal(journeyForPath('/overview')?.stage, 'Request');
    assert.equal(journeyForPath('/quotations')?.stage, 'Quotes');
    assert.equal(journeyForPath('/ai/sourcex')?.stage, 'Quotes');
    assert.equal(journeyForPath('/ai/quoteshield')?.stage, 'Quotes');
    assert.equal(journeyForPath('/blockchain/midnight')?.stage, 'Eligibility');
    assert.equal(journeyForPath('/approvals')?.stage, 'Approval');
    assert.equal(journeyForPath('/ai/actiontwin')?.stage, 'Approval');
    assert.equal(journeyForPath('/blockchain/cardano')?.stage, 'Escrow');
    assert.equal(journeyForPath('/blockchain/receipts')?.stage, 'Receipt');
  });
  it('tolerates a trailing slash and a query string', () => {
    assert.equal(journeyForPath('/trust/')?.stage, 'Approval');
    assert.equal(journeyForPath('/workspace?procurement_id=x')?.stage, 'Request');
  });
  it('returns null for unknown or missing paths', () => {
    assert.equal(journeyForPath('/'), null);
    assert.equal(journeyForPath('/other'), null);
    assert.equal(journeyForPath(null), null);
  });
  it('chains the screens in order and ends at settlement', () => {
    assert.equal(journeyForPath('/workspace')?.nextHref, '/trust');
    assert.equal(journeyForPath('/trust')?.nextHref, '/settlement');
    assert.equal(journeyForPath('/settlement')?.nextHref, null);
  });
  it('never claims an earlier step is complete', () => {
    for (const p of ['/workspace', '/trust', '/settlement']) {
      const j = journeyForPath(p)!;
      assert.ok(!/complete|done|verified/i.test(j.here + (j.next ?? '')));
    }
  });
  it('nav items cover exactly the three screens', () => {
    assert.deepEqual(NAV_ITEMS.map(n => n.href), ['/workspace', '/trust', '/settlement']);
  });
});
