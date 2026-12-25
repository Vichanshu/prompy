import type { Prisma } from "@/lib/generated/prisma/client";
import { publicPromptWhere } from "@/lib/discovery/listing";
import type { CollectionDefinition } from "./definitions";

/** Shared by overview counts, previews and detail results. Never match AI-tool
 * tags or an editing revision; no hub fallback that silently widens a theme.
 */
export function collectionWhere(collection: CollectionDefinition, showSamples: boolean, now = new Date()): Prisma.PromptWhereInput {
  return {
    AND: [
      publicPromptWhere(showSamples, now),
      { publishedRevision: { is: { tags: { some: { tag: { kind: "topic", slug: { in: [...collection.topicTags] } } } } } } },
    ],
  };
}
