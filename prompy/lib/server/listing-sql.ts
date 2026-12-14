import "server-only";
import { Prisma } from "@/lib/generated/prisma/client";

/**
 * The public-listing rule as raw SQL conditions on the prompt alias `p`, for
 * queries Prisma's query builder cannot express (search, single-snapshot
 * reads). Must match publicPromptWhere in lib/discovery/listing.ts: public,
 * published, with a published revision, samples only when shown, and an
 * owner who is not actively banned.
 */
export function publicListingConditions(showSamples: boolean): Prisma.Sql[] {
  const conditions = [
    Prisma.sql`p."visibility" = 'public'`,
    Prisma.sql`p."status" = 'published'`,
    Prisma.sql`p."published_revision_id" IS NOT NULL`,
    Prisma.sql`p."published_at" IS NOT NULL`,
    Prisma.sql`NOT EXISTS (
      SELECT 1 FROM "user" u WHERE u."id" = p."owner_id" AND u."banned"
         AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))`,
  ];
  if (!showSamples) conditions.push(Prisma.sql`NOT p."is_seed"`);
  return conditions;
}
