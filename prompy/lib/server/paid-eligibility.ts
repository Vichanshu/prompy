import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { eligibilityMessage, paidEligibility, type PaidEligibility } from "@/lib/publishing/eligibility";
import { HttpError } from "./http-error";
import { getSettings } from "./settings";

type Client = Prisma.TransactionClient | typeof db;

/** Counted from what is public now: archived, private and unapproved prompts do not count. */
export async function readPaidEligibility(ownerId: string, client: Client = db): Promise<PaidEligibility> {
  const listed = { ownerId, status: "published", visibility: "public" } as const;
  const [stars, published] = await Promise.all([
    client.star.count({ where: { userId: { not: ownerId }, prompt: listed } }),
    client.prompt.count({ where: { ...listed, access: "free" } }),
  ]);
  // The admins' current thresholds (an environment variable still sets them until an admin changes one).
  const settings = await getSettings();
  return paidEligibility({ stars, published }, { minStars: settings.paid_min_stars, minPublished: settings.paid_min_prompts });
}

export async function requirePaidEligibility(ownerId: string, client: Client): Promise<void> {
  const eligibility = await readPaidEligibility(ownerId, client);
  if (!eligibility.allowed) throw new HttpError(403, eligibilityMessage(eligibility));
}
