// Workstream 4 — Real LKR Purchasing-Budget RateProvider & Exact Integer Minor-Unit Money Math.
//
// Core Integrity & Money Rules:
// - ZERO floating-point arithmetic for monetary amounts or exchange rates.
//   All money values use currency-tagged integer minor units (`bigint`):
//     * LKR: cents (1 LKR = 100 minor units)
//     * USD: cents (1 USD = 100 minor units)
//     * tADA: lovelace (1 tADA = 1,000,000 minor units; testnet ONLY — zero monetary value)
// - Rates are stored as exact BigInt rationals (`numerator / denominator`) parsed from decimal strings.
// - Every rate carries explicit provenance: `source`, `rateType`, `fetchedAtIso`, `stalenessMs`,
//   and `provenance` (`LIVE` | `CACHED` | `EMULATED` | `SIMULATED` | `UNAVAILABLE`).
// - FAIL CLOSED: if a rate is stale (`stalenessMs > maxAgeMs`) or unavailable (HTTP error, timeout,
//   malformed payload, or missing `FX_API_KEY`), spend authorization is BLOCKED with `UNAVAILABLE`.
//   Never silently fall back to a made-up rate.

export type CurrencyCode = "LKR" | "USD" | "tADA";
export type RatePair = "USD/LKR" | "tADA/LKR" | "LKR/USD";
export type RateProvenance = "LIVE" | "CACHED" | "EMULATED" | "SIMULATED" | "UNAVAILABLE";
export type RoundingMode = "HALF_EVEN" | "FLOOR" | "CEIL";

export const MINOR_UNIT_SCALE: Readonly<Record<CurrencyCode, bigint>> = {
  LKR: 100n,
  USD: 100n,
  tADA: 1_000_000n,
};

export interface Money<C extends CurrencyCode = CurrencyCode> {
  readonly currency: C;
  readonly minorUnits: bigint;
}

export function money<C extends CurrencyCode>(currency: C, minorUnits: bigint): Money<C> {
  if (typeof minorUnits !== "bigint") {
    throw new TypeError("minorUnits must be a bigint (no floats permitted)");
  }
  return { currency, minorUnits };
}

/** Parses a decimal string (e.g. "70000.50") into exact integer minor units without floats. */
export function parseDecimalToMinorUnits<C extends CurrencyCode>(currency: C, raw: string): Money<C> {
  const trimmed = raw.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid decimal money string for ${currency}: "${raw}"`);
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]!);
  const fracRaw = match[3] ?? "";
  const decimals = currency === "tADA" ? 6 : 2;
  if (fracRaw.length > decimals) {
    throw new RangeError(`Too many decimal places for ${currency} (max ${decimals}): "${raw}"`);
  }
  const paddedFrac = fracRaw.padEnd(decimals, "0");
  const scale = MINOR_UNIT_SCALE[currency];
  return money(currency, sign * (whole * scale + BigInt(paddedFrac || "0")));
}

export function formatMoney<C extends CurrencyCode>(m: Money<C>): string {
  const decimals = m.currency === "tADA" ? 6 : 2;
  const scale = MINOR_UNIT_SCALE[m.currency];
  const sign = m.minorUnits < 0n ? "-" : "";
  const abs = m.minorUnits < 0n ? -m.minorUnits : m.minorUnits;
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(decimals, "0");
  return `${sign}${whole.toString()}.${frac}`;
}

export function addMoney<C extends CurrencyCode>(a: Money<C>, b: Money<C>): Money<C> {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: cannot add ${a.currency} and ${b.currency}`);
  }
  return money(a.currency, a.minorUnits + b.minorUnits);
}

export function subMoney<C extends CurrencyCode>(a: Money<C>, b: Money<C>): Money<C> {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: cannot subtract ${b.currency} from ${a.currency}`);
  }
  return money(a.currency, a.minorUnits - b.minorUnits);
}

export function sumReservationTotals<C extends CurrencyCode>(
  currency: C,
  items: readonly Money<C>[],
): Money<C> {
  let total = 0n;
  for (const item of items) {
    if (item.currency !== currency) {
      throw new Error(`Currency mismatch in reservation total: expected ${currency}, got ${item.currency}`);
    }
    if (item.minorUnits < 0n) {
      throw new RangeError("Reservation amount cannot be negative");
    }
    total += item.minorUnits;
  }
  return money(currency, total);
}

/** Parses a positive decimal exchange rate string (e.g. "295.4500") into an exact BigInt rational. */
export function parseDecimalRate(raw: string): { readonly numerator: bigint; readonly denominator: bigint } {
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid exchange rate string: "${raw}"`);
  }
  const frac = match[2] ?? "";
  const denominator = 10n ** BigInt(frac.length);
  const numerator = BigInt(match[1]! + frac);
  if (numerator <= 0n) {
    throw new RangeError(`Exchange rate must be strictly positive: "${raw}"`);
  }
  return { numerator, denominator };
}

/** Exact BigInt division with explicit rounding mode (zero floating-point). */
export function divideBigInt(numerator: bigint, denominator: bigint, mode: RoundingMode = "HALF_EVEN"): bigint {
  if (denominator <= 0n) throw new RangeError("Denominator must be positive");
  if (numerator < 0n) {
    throw new RangeError("Monetary conversion amount must be non-negative");
  }
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) return quotient;
  if (mode === "FLOOR") return quotient;
  if (mode === "CEIL") return quotient + 1n;
  // HALF_EVEN (banker's rounding)
  const twiceRem = remainder * 2n;
  if (twiceRem > denominator) return quotient + 1n;
  if (twiceRem < denominator) return quotient;
  return quotient % 2n === 0n ? quotient : quotient + 1n;
}

export interface RateQuote {
  readonly pair: RatePair;
  readonly numerator: bigint;
  readonly denominator: bigint;
  readonly rateDisplay: string;
  readonly source: string;
  readonly rateType: "spot_mid" | "official_indicative" | "recorded_fixture";
  readonly fetchedAtIso: string;
  readonly maxAgeMs: number;
  readonly stalenessMs: number;
  readonly provenance: Exclude<RateProvenance, "UNAVAILABLE">;
}

export type RateLookupResult =
  | { readonly ok: true; readonly quote: RateQuote }
  | {
      readonly ok: false;
      readonly provenance: "UNAVAILABLE";
      readonly code: "RATE_STALE" | "RATE_UNAVAILABLE" | "MISSING_CREDENTIAL" | "RATE_MALFORMED";
      readonly message: string;
    };

export interface RateProvider {
  readonly name: string;
  getRate(pair: RatePair, now?: Date): Promise<RateLookupResult>;
}

/**
 * Converts a non-negative monetary amount using an exact BigInt rational rate and explicit rounding mode.
 * Example: USD/LKR rate 295.50 converts Money<"USD"> -> Money<"LKR">.
 */
export function convertMoney<From extends CurrencyCode, To extends CurrencyCode>(
  amount: Money<From>,
  toCurrency: To,
  quote: Pick<RateQuote, "numerator" | "denominator">,
  roundingMode: RoundingMode = "HALF_EVEN",
): Money<To> {
  if (amount.minorUnits < 0n) {
    throw new RangeError("Cannot convert negative money amount");
  }
  const fromScale = MINOR_UNIT_SCALE[amount.currency];
  const toScale = MINOR_UNIT_SCALE[toCurrency];
  const num = amount.minorUnits * quote.numerator * toScale;
  const den = quote.denominator * fromScale;
  return money(toCurrency, divideBigInt(num, den, roundingMode));
}

export type FxPlan = "free" | "pro" | "business";

/**
 * ExchangeRate-API v6 upstream update intervals and matching default staleness thresholds.
 * Verified against https://www.exchangerate-api.com/docs/overview and https://www.exchangerate-api.com/terms.
 * Note: Free tier is strictly demo-only (24h updates, no LTS SLA).
 */
export const FX_PLAN_CADENCE_MS: Readonly<
  Record<
    FxPlan,
    { readonly updateIntervalMs: number; readonly defaultMaxAgeMs: number; readonly demoOnly: boolean }
  >
> = {
  free: {
    updateIntervalMs: 24 * 60 * 60 * 1000, // 24 hours
    defaultMaxAgeMs: 25 * 60 * 60 * 1000, // 25 hours (24h + 1h buffer)
    demoOnly: true,
  },
  pro: {
    updateIntervalMs: 60 * 60 * 1000, // 60 minutes
    defaultMaxAgeMs: 90 * 60 * 1000, // 90 minutes (60m + 30m buffer)
    demoOnly: false,
  },
  business: {
    updateIntervalMs: 5 * 60 * 1000, // 5 minutes
    defaultMaxAgeMs: 15 * 60 * 1000, // 15 minutes (5m + 10m buffer)
    demoOnly: false,
  },
};

export const DEFAULT_FX_PLAN: FxPlan = "business";
export const DEFAULT_MAX_RATE_AGE_MS = FX_PLAN_CADENCE_MS[DEFAULT_FX_PLAN].defaultMaxAgeMs; // 15 minutes

/**
 * Resolves the effective FX staleness threshold from the configured plan and explicit maxAgeMs,
 * emitting startup warnings when the configured plan and threshold are inconsistent or when
 * a demo-only free-tier plan is selected.
 */
export function resolveFxStalenessConfig(config: {
  readonly plan?: FxPlan;
  readonly maxAgeMs?: number;
  readonly onWarning?: (message: string) => void;
}): { readonly plan: FxPlan; readonly maxAgeMs: number; readonly warnings: readonly string[] } {
  const plan: FxPlan = config.plan ?? DEFAULT_FX_PLAN;
  const spec = FX_PLAN_CADENCE_MS[plan];
  const maxAgeMs = config.maxAgeMs ?? spec.defaultMaxAgeMs;
  const warnings: string[] = [];

  if (spec.demoOnly) {
    warnings.push(
      `[SEYVIXA FX] Configured plan "free" is DEMO-ONLY (updates every 24h, no LTS SLA). Do not use a free-tier FX key for production spend authorization.`,
    );
  }
  if (config.maxAgeMs !== undefined && config.maxAgeMs < spec.updateIntervalMs) {
    warnings.push(
      `[SEYVIXA FX] Inconsistent config: maxAgeMs (${config.maxAgeMs}ms) is shorter than plan "${plan}" upstream update interval (${spec.updateIntervalMs}ms); valid rates will be falsely rejected as RATE_STALE.`,
    );
  } else if (config.maxAgeMs !== undefined && config.maxAgeMs > spec.defaultMaxAgeMs * 2) {
    warnings.push(
      `[SEYVIXA FX] Inconsistent config: maxAgeMs (${config.maxAgeMs}ms) is more than 2x the recommended threshold (${spec.defaultMaxAgeMs}ms) for plan "${plan}"; stale rates may be accepted.`,
    );
  }

  const warnFn = config.onWarning ?? ((msg: string) => console.warn(msg));
  for (const w of warnings) {
    warnFn(w);
  }
  return { plan, maxAgeMs, warnings };
}

/**
 * Live FX API RateProvider (e.g. ExchangeRate-API v6 / CBSL JSON mirror).
 * Strictly fail-closed:
 * - Missing `apiKey` -> `MISSING_CREDENTIAL` (`UNAVAILABLE`)
 * - HTTP error / network timeout -> `RATE_UNAVAILABLE` (`UNAVAILABLE`)
 * - Stale timestamp (`now - fetchedAt > maxAgeMs`) -> `RATE_STALE` (`UNAVAILABLE`)
 */
export function createLiveFxRateProvider(config: {
  readonly apiKey?: string;
  readonly plan?: FxPlan;
  readonly baseUrl?: string;
  readonly sourceName?: string;
  readonly maxAgeMs?: number;
  readonly timeoutMs?: number;
  readonly onWarning?: (message: string) => void;
  readonly fetch?: typeof globalThis.fetch;
}): RateProvider {
  const { maxAgeMs } = resolveFxStalenessConfig({
    plan: config.plan,
    maxAgeMs: config.maxAgeMs,
    onWarning: config.onWarning,
  });
  const timeoutMs = config.timeoutMs ?? 5_000;
  const fetchFn = config.fetch ?? globalThis.fetch;
  const sourceName = config.sourceName ?? "ExchangeRate-API v6 (Official Spot)";

  return {
    name: sourceName,
    async getRate(pair: RatePair, now: Date = new Date()): Promise<RateLookupResult> {
      const apiKey = config.apiKey?.trim();
      if (!apiKey || apiKey.startsWith("REPLACE_ME")) {
        return {
          ok: false,
          provenance: "UNAVAILABLE",
          code: "MISSING_CREDENTIAL",
          message: "FX_API_KEY is not configured (BLOCKED — needs credential).",
        };
      }
      const [base, target] = pair.split("/") as [string, string];
      const baseUrl = (config.baseUrl ?? "https://v6.exchangerate-api.com/v6").replace(/\/+$/, "");
      const url = `${baseUrl}/${encodeURIComponent(apiKey)}/pair/${encodeURIComponent(base)}/${encodeURIComponent(target)}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(url, { signal: controller.signal });
        if (!res.ok) {
          return {
            ok: false,
            provenance: "UNAVAILABLE",
            code: "RATE_UNAVAILABLE",
            message: `FX provider returned HTTP ${String(res.status)} (fail closed).`,
          };
        }
        const body = (await res.json()) as {
          result?: string;
          conversion_rate?: number | string;
          time_last_update_unix?: number;
        };
        if (body.result !== "success" || body.conversion_rate === undefined) {
          return {
            ok: false,
            provenance: "UNAVAILABLE",
            code: "RATE_MALFORMED",
            message: "FX provider returned malformed rate payload (fail closed).",
          };
        }
        const rateStr = String(body.conversion_rate);
        const { numerator, denominator } = parseDecimalRate(rateStr);
        const fetchedAtMs =
          typeof body.time_last_update_unix === "number"
            ? body.time_last_update_unix * 1000
            : now.getTime();
        const stalenessMs = Math.max(0, now.getTime() - fetchedAtMs);
        if (stalenessMs > maxAgeMs) {
          return {
            ok: false,
            provenance: "UNAVAILABLE",
            code: "RATE_STALE",
            message: `FX rate for ${pair} is stale (${stalenessMs}ms > ${maxAgeMs}ms maxAge). Spend authorization blocked.`,
          };
        }
        return {
          ok: true,
          quote: {
            pair,
            numerator,
            denominator,
            rateDisplay: rateStr,
            source: sourceName,
            rateType: "spot_mid",
            fetchedAtIso: new Date(fetchedAtMs).toISOString(),
            maxAgeMs,
            stalenessMs,
            provenance: "LIVE",
          },
        };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        return {
          ok: false,
          provenance: "UNAVAILABLE",
          code: "RATE_UNAVAILABLE",
          message: isAbort
            ? `FX provider timed out after ${timeoutMs}ms (fail closed).`
            : "FX provider unreachable (fail closed).",
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Recorded-fixture provider explicitly labelled `CACHED` or `EMULATED` (never `LIVE`).
 * Still enforces staleness fail-closed when `enforceStaleness` is true.
 */
export function createRecordedFixtureRateProvider(config: {
  readonly rates: Readonly<Partial<Record<RatePair, string>>>;
  readonly fetchedAtIso: string;
  readonly provenance?: "CACHED" | "EMULATED" | "SIMULATED";
  readonly maxAgeMs?: number;
  readonly source?: string;
}): RateProvider {
  const maxAgeMs = config.maxAgeMs ?? DEFAULT_MAX_RATE_AGE_MS;
  const provenance = config.provenance ?? "CACHED";
  const source = config.source ?? "CBSL Indicative Recorded Fixture (offline)";

  return {
    name: source,
    async getRate(pair: RatePair, now: Date = new Date()): Promise<RateLookupResult> {
      const rateStr = config.rates[pair];
      if (!rateStr) {
        return {
          ok: false,
          provenance: "UNAVAILABLE",
          code: "RATE_UNAVAILABLE",
          message: `No recorded fixture rate for pair ${pair}.`,
        };
      }
      const fetchedAtMs = Date.parse(config.fetchedAtIso);
      if (!Number.isFinite(fetchedAtMs)) {
        return {
          ok: false,
          provenance: "UNAVAILABLE",
          code: "RATE_MALFORMED",
          message: "Invalid fixture fetchedAtIso timestamp.",
        };
      }
      const stalenessMs = Math.max(0, now.getTime() - fetchedAtMs);
      if (stalenessMs > maxAgeMs) {
        return {
          ok: false,
          provenance: "UNAVAILABLE",
          code: "RATE_STALE",
          message: `Fixture rate for ${pair} is stale (${stalenessMs}ms > ${maxAgeMs}ms). Spend authorization blocked.`,
        };
      }
      const { numerator, denominator } = parseDecimalRate(rateStr);
      return {
        ok: true,
        quote: {
          pair,
          numerator,
          denominator,
          rateDisplay: rateStr,
          source,
          rateType: "recorded_fixture",
          fetchedAtIso: config.fetchedAtIso,
          maxAgeMs,
          stalenessMs,
          provenance,
        },
      };
    },
  };
}

/**
 * Fail-closed budget spend authorization gate backed by a RateProvider.
 * Blocks new spend whenever rate lookup fails or is stale (`UNAVAILABLE`), or when
 * converted amount exceeds remaining LKR budget.
 */
export async function authorizeSpendWithRate(input: {
  readonly provider: RateProvider;
  readonly pair: RatePair;
  readonly requestAmount: Money;
  readonly remainingBudgetLkr: Money<"LKR">;
  readonly roundingMode?: RoundingMode;
  readonly now?: Date;
}): Promise<
  | {
      readonly ok: true;
      readonly requiredLkr: Money<"LKR">;
      readonly remainingAfterLkr: Money<"LKR">;
      readonly quote: RateQuote;
    }
  | {
      readonly ok: false;
      readonly status: "UNAVAILABLE" | "BUDGET_EXCEEDED";
      readonly reason: string;
    }
> {
  const lookup = await input.provider.getRate(input.pair, input.now);
  if (!lookup.ok) {
    return {
      ok: false,
      status: "UNAVAILABLE",
      reason: `${lookup.code}: ${lookup.message}`,
    };
  }
  const requiredLkr =
    input.requestAmount.currency === "LKR"
      ? (input.requestAmount as Money<"LKR">)
      : convertMoney(input.requestAmount, "LKR", lookup.quote, input.roundingMode ?? "CEIL");
  if (requiredLkr.minorUnits > input.remainingBudgetLkr.minorUnits) {
    return {
      ok: false,
      status: "BUDGET_EXCEEDED",
      reason: `Required LKR ${formatMoney(requiredLkr)} exceeds remaining budget LKR ${formatMoney(input.remainingBudgetLkr)}.`,
    };
  }
  return {
    ok: true,
    requiredLkr,
    remainingAfterLkr: subMoney(input.remainingBudgetLkr, requiredLkr),
    quote: lookup.quote,
  };
}
