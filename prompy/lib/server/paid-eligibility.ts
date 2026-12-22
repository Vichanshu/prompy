import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { eligibilityMessage, paidEligibility, type PaidEligibility } from "@/lib/publishing/eligibility";
import { HttpError } from "./http-error";
import { getSettings } from "./settings";
import type { SettingValues } from "@/lib/settings/definitions";

type Client = Prisma.TransactionClient | typeof db;

/** Counted from what is public now: archived, private and unapproved prompts do not count. */
export async function readPaidEligibility(ownerId: string, client: Client = db, settings?: SettingValues): Promise<PaidEligibility> {
  const listed = { ownerId, status: "published", visibility: "public" } as const;
  const [stars, published] = await Promise.all([
    client.star.count({ where: { userId: { not: ownerId }, prompt: listed } }),
    client.prompt.count({ where: { ...listed, access: "free" } }),
  ]);
  // The admins' current thresholds, read here only outside a transaction (inside one, the caller passes them).
  const thresholds = settings ?? (await getSettings());
  return paidEligibility({ stars, published }, { minStars: thresholds.paid_min_stars, minPublished: thresholds.paid_min_prompts });
}

/** `settings` is required: a caller inside a transaction must resolve them first, so a cache miss never waits for a second connection while the transaction holds one. */
export async function requirePaidEligibility(ownerId: string, client: Client, settings: SettingValues): Promise<void> {
  const eligibility = await readPaidEligibility(ownerId, client, settings);
  if (!eligibility.allowed) throw new HttpError(403, eligibilityMessage(eligibility));
}
