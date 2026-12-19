/**
 * Who may publish a paid prompt: enough stars from other people, or enough
 * approved free prompts. Anyone may publish free ones. Pure, shared by the
 * server and the editor.
 */

export type PaidListingPolicy = { minStars: number; minPublished: number };
export type CreatorRecord = { stars: number; published: number };
export type PaidEligibility = CreatorRecord & PaidListingPolicy & { allowed: boolean };

export const DEFAULT_PAID_LISTING: PaidListingPolicy = { minStars: 50, minPublished: 5 };

const count = (value: string | undefined, fallback: number) =>
  value !== undefined && /^\d{1,6}$/.test(value.trim()) ? Number(value.trim()) : fallback;

/** PAID_MIN_STARS and PAID_MIN_PROMPTS change the numbers; a bad value keeps the default. */
export function readPaidListingPolicy(env: Record<string, string | undefined>): PaidListingPolicy {
  return {
    minStars: count(env.PAID_MIN_STARS, DEFAULT_PAID_LISTING.minStars),
    minPublished: count(env.PAID_MIN_PROMPTS, DEFAULT_PAID_LISTING.minPublished),
  };
}

export function paidEligibility(record: CreatorRecord, policy: PaidListingPolicy): PaidEligibility {
  return { ...record, ...policy, allowed: record.stars >= policy.minStars || record.published >= policy.minPublished };
}

export function eligibilityMessage(e: PaidEligibility): string {
  return `To publish a paid prompt you need ${e.minStars} stars from other people (you have ${e.stars}) or ${e.minPublished} approved free prompts (you have ${e.published}).`;
}
