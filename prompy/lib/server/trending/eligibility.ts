import "server-only";
import { Prisma } from "@/lib/generated/prisma/client";
import { publicListingConditions } from "@/lib/server/listing-sql";

/**
 * Which stars may count, as SQL conditions on the aliases `s` (star), `u` (the person who starred)
 * and `p` (prompt): the person is verified, and starring your own prompt does not count. The same
 * rule for the nightly chart and for Hot right now.
 */
export const countableStar = Prisma.sql`u."email_verified" AND s."user_id" IS DISTINCT FROM p."owner_id"`;

/** Public, published prompts of creators who are not banned (alias `p`), with samples only when shown. */
export const publicPrompt = (showSamples: boolean) => Prisma.join(publicListingConditions(showSamples), " AND ");
