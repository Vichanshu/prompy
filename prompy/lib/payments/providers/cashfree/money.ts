/**
 * Cashfree sends and expects amounts as decimal numbers in rupees (170.00).
 * Prompy stores whole paise. These two functions are the only conversion, and
 * the reverse direction refuses anything that is not exactly a whole number of
 * paise (a value like 170.005 or 0.1 + 0.2 is never rounded into a match).
 */

const MAX_MINOR = 100_000_000_000; // far above any price; keeps the arithmetic exact

/** Paise to the rupee decimal Cashfree expects. */
export function minorToRupees(minor: number): number {
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > MAX_MINOR) throw new RangeError("invalid amount");
  return minor / 100;
}

/** Cashfree's rupee decimal to whole paise, or null when it is not a clean amount. */
export function rupeesToMinor(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const minor = Math.round(value * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > MAX_MINOR) return null;
  // Exact only if printing the paise back as rupees gives the same number.
  return minorToRupees(minor) === value ? minor : null;
}
