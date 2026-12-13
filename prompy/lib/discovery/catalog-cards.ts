import { getCreator, getHub } from "@/lib/catalog";
import type { PublicPrompt } from "@/lib/domain";
import { normaliseTags } from "@/lib/drafts/text";
import type { PromptCardData } from "./types";

/**
 * Card data for pages that still read the sample catalog (collections,
 * creator pages, the demo library). Always marked as a sample, with no star
 * count because the catalog has no real stars.
 */
export function catalogCard(prompt: PublicPrompt): PromptCardData {
  const creator = getCreator(prompt.creatorId);
  const hub = getHub(prompt.hub);
  return {
    id: prompt.id,
    slug: prompt.slug,
    type: prompt.type,
    title: prompt.title,
    summary: prompt.description,
    hub: hub ? { slug: hub.slug, name: hub.name, image: prompt.image } : null,
    tags: normaliseTags(prompt.tags),
    access: prompt.access,
    priceMinor: prompt.access === "paid" ? prompt.priceMinor : null,
    currency: prompt.access === "paid" ? "INR" : null,
    starCount: null,
    author: {
      handle: null,
      // Sample-catalog creators have no real profile page.
      href: null,
      name: creator?.name ?? "Prompy Studio",
      initials: creator?.initials ?? "P",
      avatar: null,
      official: creator?.official ?? false,
    },
    isSample: true,
  };
}
