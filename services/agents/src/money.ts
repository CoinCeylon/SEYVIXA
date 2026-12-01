// Exact integer-cent LKR arithmetic for SEYVIXA agents (Phase A Defect #8).
// Simulated LKR amounts must never use IEEE-754 floating-point parseFloat().

const LKR_DECIMAL_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses a positive or zero decimal LKR string (or finite non-negative number) into exact integer cents (BigInt).
 * Returns null for negative, malformed, or >2-decimal inputs (fail closed).
 */
export function parseLkrToCents(value: string | number): bigint | null {
  let normalized: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    normalized = value.toFixed(2);
  } else if (typeof value === "string") {
    normalized = value.trim();
  } else {
    return null;
  }

  const match = LKR_DECIMAL_RE.exec(normalized);
  if (!match) return null;

  const whole = BigInt(match[1]!);
  const fracRaw = match[2] ?? "";
  const fracPadded = fracRaw.padEnd(2, "0");
  return whole * 100n + BigInt(fracPadded);
}

/**
 * Formats exact integer cents (BigInt) to a canonical 2-decimal LKR string (e.g. 7000000n -> "70000.00").
 */
export function formatCentsToLkr(cents: bigint): string {
  if (cents < 0n) {
    throw new RangeError("LKR cents cannot be negative");
  }
  const whole = cents / 100n;
  const frac = (cents % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${frac}`;
}

/**
 * Computes exact unit_price_cents * quantity using BigInt.
 */
export function multiplyCentsByQuantity(unitPriceCents: bigint, quantity: number): bigint | null {
  if (!Number.isInteger(quantity) || quantity <= 0) return null;
  return unitPriceCents * BigInt(quantity);
}
