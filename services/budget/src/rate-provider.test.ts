// Workstream 4 — LKR RateProvider, Fail-Closed Staleness, Integer Minor-Unit Money & Property Tests.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FX_PLAN_CADENCE_MS,
  addMoney,
  authorizeSpendWithRate,
  convertMoney,
  createLiveFxRateProvider,
  createRecordedFixtureRateProvider,
  formatMoney,
  money,
  parseDecimalRate,
  parseDecimalToMinorUnits,
  resolveFxStalenessConfig,
  subMoney,
  sumReservationTotals,
} from "./rate-provider.ts";

describe("WS4 — Integer Minor-Unit Money Math (Zero Floats)", () => {
  it("parses, formats, adds, subtracts, and totals reservations with exact BigInt cents", () => {
    const a = parseDecimalToMinorUnits("LKR", "70000.10");
    const b = parseDecimalToMinorUnits("LKR", "0.20");
    const sum = addMoney(a, b);
    assert.equal(sum.minorUnits, 7_000_030n);
    assert.equal(formatMoney(sum), "70000.30"); // No 0.1 + 0.2 = 0.30000000000000004 float bug

    const diff = subMoney(sum, b);
    assert.equal(formatMoney(diff), "70000.10");

    const total = sumReservationTotals("LKR", [a, b, parseDecimalToMinorUnits("LKR", "25000.00")]);
    assert.equal(formatMoney(total), "95000.30");

    assert.throws(() => parseDecimalToMinorUnits("LKR", "10.123"));
    assert.throws(() => addMoney(a, parseDecimalToMinorUnits("USD", "10.00") as never));
  });

  it("enforces explicit rounding modes (FLOOR, CEIL, HALF_EVEN) during FX conversion", () => {
    const usd = parseDecimalToMinorUnits("USD", "1.00"); // 100 cents
    const rate = parseDecimalRate("295.555"); // 29555.5 LKR cents
    assert.equal(formatMoney(convertMoney(usd, "LKR", rate, "FLOOR")), "295.55");
    assert.equal(formatMoney(convertMoney(usd, "LKR", rate, "CEIL")), "295.56");
    // 29555.5 -> HALF_EVEN rounds to even 29556
    assert.equal(formatMoney(convertMoney(usd, "LKR", rate, "HALF_EVEN")), "295.56");

    const rateEven = parseDecimalRate("295.545"); // 29554.5 -> HALF_EVEN rounds to even 29554
    assert.equal(formatMoney(convertMoney(usd, "LKR", rateEven, "HALF_EVEN")), "295.54");
  });

  it("property-based test (200 deterministic trials): monotonicity, rounding bounds, and exact reconciliation", () => {
    let seed = 0x5e71a2026n;
    const nextRand = (max: bigint): bigint => {
      seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
      return seed % max;
    };

    for (let i = 0; i < 200; i += 1) {
      const minor1 = nextRand(10_000_000n);
      const minor2 = minor1 + nextRand(10_000_000n);
      const rateNum = 100_00n + nextRand(500_00n);
      const rate = { numerator: rateNum, denominator: 100n };

      const m1 = money("USD", minor1);
      const m2 = money("USD", minor2);
      const f1 = convertMoney(m1, "LKR", rate, "FLOOR");
      const c1 = convertMoney(m1, "LKR", rate, "CEIL");
      const h1 = convertMoney(m1, "LKR", rate, "HALF_EVEN");
      const h2 = convertMoney(m2, "LKR", rate, "HALF_EVEN");

      // Rounding bounds: FLOOR <= HALF_EVEN <= CEIL and CEIL - FLOOR <= 1 minor unit
      assert.ok(f1.minorUnits <= h1.minorUnits && h1.minorUnits <= c1.minorUnits);
      assert.ok(c1.minorUnits - f1.minorUnits <= 1n);
      // Monotonicity: minor1 <= minor2 => converted(m1) <= converted(m2)
      assert.ok(h1.minorUnits <= h2.minorUnits);
      // Exact reconciliation: total - part1 === part2
      const combined = sumReservationTotals("LKR", [h1, h2]);
      assert.equal(subMoney(combined, h1).minorUnits, h2.minorUnits);
    }
  });
});

describe("WS4 — RateProvider Provenance & Fail-Closed Spend Authorization", () => {
  it("fails closed with UNAVAILABLE when FX_API_KEY is missing, HTTP errors occur, or rate is stale", async () => {
    const now = new Date("2026-12-11T12:00:00.000Z");

    // Missing credential
    const noKey = createLiveFxRateProvider({});
    const r1 = await authorizeSpendWithRate({
      provider: noKey,
      pair: "USD/LKR",
      requestAmount: parseDecimalToMinorUnits("USD", "100.00"),
      remainingBudgetLkr: parseDecimalToMinorUnits("LKR", "50000.00"),
      now,
    });
    assert.equal(r1.ok, false);
    if (!r1.ok) {
      assert.equal(r1.status, "UNAVAILABLE");
      assert.match(r1.reason, /MISSING_CREDENTIAL/);
    }

    // HTTP 503 failure injection
    const errProvider = createLiveFxRateProvider({
      apiKey: "test-key",
      fetch: (async () => new Response("down", { status: 503 })) as typeof globalThis.fetch,
    });
    const r2 = await authorizeSpendWithRate({
      provider: errProvider,
      pair: "USD/LKR",
      requestAmount: parseDecimalToMinorUnits("USD", "10.00"),
      remainingBudgetLkr: parseDecimalToMinorUnits("LKR", "50000.00"),
      now,
    });
    assert.equal(r2.ok, false);
    if (!r2.ok) assert.equal(r2.status, "UNAVAILABLE");

    // Stale rate (> 15 min) blocks spend authorization
    const staleProvider = createRecordedFixtureRateProvider({
      rates: { "USD/LKR": "295.50" },
      fetchedAtIso: "2026-12-11T11:30:00.000Z", // 30 min old
      maxAgeMs: 15 * 60 * 1000,
      provenance: "CACHED",
    });
    const r3 = await authorizeSpendWithRate({
      provider: staleProvider,
      pair: "USD/LKR",
      requestAmount: parseDecimalToMinorUnits("USD", "10.00"),
      remainingBudgetLkr: parseDecimalToMinorUnits("LKR", "50000.00"),
      now,
    });
    assert.equal(r3.ok, false);
    if (!r3.ok) {
      assert.equal(r3.status, "UNAVAILABLE");
      assert.match(r3.reason, /RATE_STALE/);
    }
  });

  it("authorizes spend with fresh CACHED fixture provider and rejects over-budget amounts", async () => {
    const now = new Date("2026-12-11T12:05:00.000Z");
    const cached = createRecordedFixtureRateProvider({
      rates: { "USD/LKR": "295.50" },
      fetchedAtIso: "2026-12-11T12:00:00.000Z",
      provenance: "CACHED",
    });

    const ok = await authorizeSpendWithRate({
      provider: cached,
      pair: "USD/LKR",
      requestAmount: parseDecimalToMinorUnits("USD", "100.00"),
      remainingBudgetLkr: parseDecimalToMinorUnits("LKR", "30000.00"),
      now,
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.quote.provenance, "CACHED");
      assert.equal(formatMoney(ok.requiredLkr), "29550.00");
      assert.equal(formatMoney(ok.remainingAfterLkr), "450.00");
    }

    const over = await authorizeSpendWithRate({
      provider: cached,
      pair: "USD/LKR",
      requestAmount: parseDecimalToMinorUnits("USD", "200.00"),
      remainingBudgetLkr: parseDecimalToMinorUnits("LKR", "30000.00"),
      now,
    });
    assert.equal(over.ok, false);
    if (!over.ok) assert.equal(over.status, "BUDGET_EXCEEDED");
  });

  it("derives default staleness from configured FX plan and emits startup warnings on inconsistency or demo-only free tier", async () => {
    const proWarnings: string[] = [];
    const proCfg = resolveFxStalenessConfig({ plan: "pro", onWarning: (w) => proWarnings.push(w) });
    assert.equal(proCfg.maxAgeMs, FX_PLAN_CADENCE_MS.pro.defaultMaxAgeMs);
    assert.equal(proWarnings.length, 0);

    const freeWarnings: string[] = [];
    const freeCfg = resolveFxStalenessConfig({ plan: "free", onWarning: (w) => freeWarnings.push(w) });
    assert.equal(freeCfg.maxAgeMs, FX_PLAN_CADENCE_MS.free.defaultMaxAgeMs);
    assert.equal(freeWarnings.length, 1);
    assert.match(freeWarnings[0]!, /DEMO-ONLY/i);

    const tooTightWarnings: string[] = [];
    createLiveFxRateProvider({
      apiKey: "test-key",
      plan: "pro",
      maxAgeMs: 15 * 60 * 1000,
      onWarning: (w) => tooTightWarnings.push(w),
    });
    assert.equal(tooTightWarnings.length, 1);
    assert.match(tooTightWarnings[0]!, /Inconsistent config.*shorter than plan "pro"/i);

    const tooLooseWarnings: string[] = [];
    createLiveFxRateProvider({
      apiKey: "test-key",
      plan: "business",
      maxAgeMs: 60 * 60 * 1000,
      onWarning: (w) => tooLooseWarnings.push(w),
    });
    assert.equal(tooLooseWarnings.length, 1);
    assert.match(tooLooseWarnings[0]!, /Inconsistent config.*more than 2x/i);
  });
});
