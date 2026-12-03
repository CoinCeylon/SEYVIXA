// UI step 2 display helper. It only highlights a row for the owner to read.
// It decides nothing: the gateway evaluates and executes actions, and eligibility here is simulated (Blueprint 13).

export interface QuoteLike {
  id: string;
  amount: string;
  quote_data?: { total_lkr?: string; eligibility_status?: string } | null;
}

function priceOf(q: QuoteLike): number {
  const n = Number(q.quote_data?.total_lkr ?? q.amount);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/** Id of the quote with the lowest price among quotes whose eligibility status is exactly "Eligible"; null if none. */
export function lowestEligibleQuoteId(quotes: readonly QuoteLike[]): string | null {
  let best: QuoteLike | null = null;
  for (const q of quotes) {
    if ((q.quote_data?.eligibility_status ?? '').trim().toLowerCase() !== 'eligible') continue;
    if (!Number.isFinite(priceOf(q))) continue;
    if (best === null || priceOf(q) < priceOf(best)) best = q;
  }
  return best ? best.id : null;
}

/** Plain-language request status for the owner. Unknown statuses are shown as stored. */
export function plainStatus(status: string): string {
  switch (status.trim().toLowerCase()) {
    case 'open': return 'Open — waiting for a decision';
    default: return status;
  }
}
