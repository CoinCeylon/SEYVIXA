import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lowestEligibleQuoteId, plainStatus } from './quote-view.ts';
import quotes from '../mocks/quotes.json' with { type: 'json' };

describe('lowestEligibleQuoteId', () => {
  it('picks Supplier A: B is cheaper but not eligible, C is dearer', () => {
    const id = lowestEligibleQuoteId(quotes as never);
    const picked = (quotes as { id: string; quote_data: { supplier_name: string } }[]).find(q => q.id === id);
    assert.equal(picked?.quote_data.supplier_name, 'Supplier A');
  });
  it('returns null when nothing is eligible or the list is empty', () => {
    assert.equal(lowestEligibleQuoteId([]), null);
    assert.equal(lowestEligibleQuoteId([{ id: 'x', amount: '1.00', quote_data: { eligibility_status: 'Not eligible' } }]), null);
  });
  it('ignores a malformed price instead of choosing it', () => {
    assert.equal(lowestEligibleQuoteId([{ id: 'x', amount: 'abc', quote_data: { eligibility_status: 'Eligible' } }]), null);
  });
  it('falls back to amount when total_lkr is missing', () => {
    assert.equal(lowestEligibleQuoteId([
      { id: 'a', amount: '90.00', quote_data: { eligibility_status: 'Eligible' } },
      { id: 'b', amount: '80.00', quote_data: { eligibility_status: 'eligible' } },
    ]), 'b');
  });
});

describe('plainStatus', () => {
  it('explains open and leaves other values as stored', () => {
    assert.match(plainStatus('open'), /Open/);
    assert.equal(plainStatus('APPROVED'), 'APPROVED');
  });
});
