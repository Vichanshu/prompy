/** The app's paid-publishing rule (prompy/lib/publishing/eligibility.ts), with the thresholds from the platform settings. */
export function paidPublishing(record: { stars: number; publishedFree: number }, thresholds: { minStars: number; minPublished: number }) {
  const { minStars, minPublished } = thresholds;
  return { minStars, minPublished, allowed: record.stars >= minStars || record.publishedFree >= minPublished };
}
