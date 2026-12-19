/** The app's paid-publishing rule (prompy/lib/publishing/eligibility.ts), with the same names and defaults. */
const count = (value: string | undefined, fallback: number) =>
  value !== undefined && /^\d{1,6}$/.test(value.trim()) ? Number(value.trim()) : fallback;

export function paidPublishing(record: { stars: number; publishedFree: number }, env: Record<string, string | undefined>) {
  const minStars = count(env.PAID_MIN_STARS, 50);
  const minPublished = count(env.PAID_MIN_PROMPTS, 5);
  return { minStars, minPublished, allowed: record.stars >= minStars || record.publishedFree >= minPublished };
}
