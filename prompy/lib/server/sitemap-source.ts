import "server-only";
import { db } from "@/lib/db";
import { publicPromptWhere } from "@/lib/discovery/listing";
import { SITEMAP_LIMIT, type SitemapSource } from "@/lib/seo/sitemap";
import { listHubs, listPublicTags, samplesShown } from "./discovery";

/**
 * The public addresses for the sitemap. Uses the same visibility rule as every
 * public listing (published, public, not by a banned creator, samples only
 * where they are shown), so a private or taken-down prompt never appears.
 */
export async function loadSitemapSource(): Promise<SitemapSource> {
  const where = publicPromptWhere(samplesShown());
  const [prompts, hubs, tags, owners] = await Promise.all([
    db.prompt.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
      take: SITEMAP_LIMIT,
      select: { slug: true, updatedAt: true },
    }),
    listHubs(),
    listPublicTags(),
    db.prompt.groupBy({ by: ["ownerId"], where: { ...where, ownerId: { not: null } }, _count: { _all: true } }),
  ]);
  const ownerIds = owners.flatMap((row) => (row.ownerId ? [row.ownerId] : []));
  const profiles = ownerIds.length
    ? await db.profile.findMany({ where: { userId: { in: ownerIds } }, select: { handle: true } })
    : [];
  return {
    prompts,
    hubs: hubs.map((hub) => hub.slug),
    tags: tags.map((tag) => tag.slug),
    creators: profiles.map((profile) => profile.handle),
  };
}
