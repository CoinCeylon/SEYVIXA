import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeGatewayError, GATEWAY_TIMEOUT_CODE, withTimeout } from './gateway-status.ts';
import { fetchProcurementWithFallback } from './api.ts';

describe('withTimeout', () => {
  it('resolves a fast promise', async () => {
    assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
  });
  it('passes through the original rejection', async () => {
    await assert.rejects(withTimeout(Promise.reject(new Error('boom')), 50), /boom/);
  });
  it('rejects a hanging promise with the timeout code', async () => {
    await assert.rejects(withTimeout(new Promise(() => {}), 20), new RegExp(GATEWAY_TIMEOUT_CODE));
  });
});

describe('describeGatewayError', () => {
  it('classifies timeout, signed-out and unreachable', () => {
    assert.equal(describeGatewayError(`${GATEWAY_TIMEOUT_CODE}: no answer`).problem, 'timeout');
    assert.equal(describeGatewayError('HTTP 401: owner session required').problem, 'signed-out');
    assert.equal(describeGatewayError('fetch failed').problem, 'unreachable');
    assert.equal(describeGatewayError('Connection refused').problem, 'unreachable');
  });
  it('tells the owner to sign in only for the signed-out case', () => {
    assert.match(describeGatewayError('HTTP 401').body, /Sign in/);
    assert.doesNotMatch(describeGatewayError('fetch failed').body, /Sign in/);
  });
});

describe('fetchProcurementWithFallback timeout', () => {
  it('falls back to labelled mock data when the gateway hangs instead of waiting forever', async () => {
    const hanging = { getProcurement: () => new Promise(() => {}) } as never;
    const res = await fetchProcurementWithFallback('40000000-0000-4000-8000-000000000001', hanging, 20);
    assert.equal(res.source, 'mock');
    assert.match(res.error ?? '', new RegExp(GATEWAY_TIMEOUT_CODE));
  });
});
