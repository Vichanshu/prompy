import Link from "next/link";
import { X } from "lucide-react";
import { formatPrice } from "@/lib/config";
import {
  browseHref,
  languageName,
  removeTag,
  tagTitle,
  type BrowseFilters,
  type BrowseOverrides,
  type BrowseSort,
} from "@/lib/discovery/query";
import type { TagLink } from "@/lib/discovery/types";

const TYPE_NAMES = { prompt: "Prompts", skill: "Skills", workflow: "Workflows" } as const;
const ACCESS_NAMES = { free: "Free", paid: "Paid" } as const;

type Chip = { key: string; label: string; overrides: BrowseOverrides };

/**
 * The visitor's own filters as chips, each with a link that removes it.
 * Names come from the lists the page already loaded; a value with no known
 * name (for example a tag no public prompt uses) is shown as typed.
 */
export function ActiveFilters({
  basePath,
  filters,
  sort,
  names,
}: {
  basePath: string;
  filters: BrowseFilters;
  sort: BrowseSort;
  names: { hubs: TagLink[]; tags: (TagLink & { aiTool: boolean })[]; aiTools: TagLink[] };
}) {
  const nameOf = (list: TagLink[], slug: string) =>
    list.find((item) => item.slug === slug)?.name ?? slug;

  const chips: Chip[] = [];
  if (filters.q) chips.push({ key: "q", label: `“${filters.q}”`, overrides: { q: undefined } });
  if (filters.hub) {
    chips.push({ key: "hub", label: nameOf(names.hubs, filters.hub), overrides: { hub: undefined } });
  }
  for (const slug of filters.tags ?? []) {
    const tag = names.tags.find((item) => item.slug === slug);
    chips.push({
      key: `tag:${slug}`,
      label: tagTitle(tag ?? { name: slug }),
      overrides: { tags: removeTag(filters, slug) },
    });
  }
  if (filters.tool) {
    chips.push({ key: "tool", label: nameOf(names.aiTools, filters.tool), overrides: { tool: undefined } });
  }
  if (filters.type) {
    chips.push({ key: "type", label: TYPE_NAMES[filters.type], overrides: { type: undefined } });
  }
  if (filters.access) {
    chips.push({ key: "access", label: ACCESS_NAMES[filters.access], overrides: { access: undefined } });
  }
  if (filters.maxPrice !== undefined) {
    chips.push({
      key: "maxPrice",
      label: `Up to ${formatPrice(filters.maxPrice * 100)}`,
      overrides: { maxPrice: undefined },
    });
  }
  if (filters.language) {
    chips.push({
      key: "language",
      label: languageName(filters.language),
      overrides: { language: undefined },
    });
  }
  if (!chips.length) return null;

  return (
    <div className="active-filters" role="group" aria-label="Active filters">
      <ul>
        {chips.map((chip) => (
          <li key={chip.key}>
            <Link
              href={browseHref(basePath, { filters, sort }, { ...chip.overrides, cursor: undefined })}
              className="active-filter"
              aria-label={`Remove filter ${chip.label}`}
            >
              <span>{chip.label}</span>
              <X size={13} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {chips.length > 1 && (
        <Link href={browseHref(basePath, { filters: {}, sort })} className="text-link">
          Clear all
        </Link>
      )}
    </div>
  );
}
