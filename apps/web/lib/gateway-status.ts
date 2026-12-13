// UI step 5: a hanging gateway call must not leave the page on a loading skeleton forever,
// and a failure must say what happened in plain words. Display only: no logic about permissions or money.

export const GATEWAY_TIMEOUT_MS = 20000;
export const GATEWAY_TIMEOUT_CODE = 'GATEWAY_TIMEOUT';

/** Rejects with Error(GATEWAY_TIMEOUT) if `promise` has not settled after `ms`. Always clears its timer. */
export function withTimeout<T>(promise: Promise<T>, ms: number = GATEWAY_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${GATEWAY_TIMEOUT_CODE}: no answer within ${Math.round(ms / 1000)} seconds`)), ms);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}

export type GatewayProblem = 'timeout' | 'signed-out' | 'unreachable';

export interface GatewayNoticeText {
  problem: GatewayProblem;
  title: string;
  body: string;
}

/** Classifies an error message from the fallback helpers into plain-language text. Technical detail stays separate. */
export function describeGatewayError(message: string): GatewayNoticeText {
  const m = message ?? '';
  if (m.includes(GATEWAY_TIMEOUT_CODE)) {
    return {
      problem: 'timeout',
      title: 'The gateway did not answer in time',
      body: 'The database gateway took too long to respond. Check that the API is running, then click Retry.',
    };
  }
  if (/\b(401|403)\b|unauthori[sz]ed|unauthenticated|not signed in|session/i.test(m)) {
    return {
      problem: 'signed-out',
      title: 'You are not signed in',
      body: 'Sign in as the owner to view and manage your live database records.',
    };
  }
  return {
    problem: 'unreachable',
    title: 'Could not reach the gateway',
    body: 'Unable to load live data from the API. Check that the API is running, then click Retry.',
  };
}
