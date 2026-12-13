import Link from "next/link";
import {
  addTag,
  browseHref,
  MAX_TAGS,
  removeTag,
  tagTitle,
  type BrowseFilters,
  type BrowseSort,
} from "@/lib/discovery/query";
import type { TagSummary } from "@/lib/discovery/types";

/**
 * Quick tag filters (for example the most used tags in a hub). Each chip
 * toggles its tag in the current filters; once the tag limit is reached the
 * unchosen ones are shown but not linked.
 */
export function TagChips({
  label,
  tags,
  basePath,
  filters,
  sort,
  lockedTags = 0,
}: {
  label: string;
  tags: TagSummary[];
  basePath: string;
  filters: BrowseFilters;
  sort: BrowseSort;
  /** Tags the route already fixes, which count towards the limit. */
  lockedTags?: number;
}) {
  if (!tags.length) return null;
  const chosen = new Set(filters.tags ?? []);
  const full = chosen.size + lockedTags >= MAX_TAGS;
  const hrefFor = (next: string[]) =>
    browseHref(basePath, { filters, sort }, { tags: next, cursor: undefined });

  return (
    <nav className="site-shell tag-chips" aria-label={label}>
      <span className="tag-chips-label" aria-hidden="true">
        {label}
      </span>
      <ul>
        {tags.map((tag) => {
          const active = chosen.has(tag.slug);
          const text = (
            <>
              {tagTitle(tag)}
              <span className="sr-only">
                , {tag.promptCount} {tag.promptCount === 1 ? "prompt" : "prompts"}
              </span>
              <span aria-hidden="true">{tag.promptCount}</span>
            </>
          );
          return (
            <li key={tag.slug}>
              {active ? (
                <Link
                  href={hrefFor(removeTag(filters, tag.slug))}
                  className="tag-chip active"
                  aria-label={`Remove tag ${tag.name}`}
                >
                  {text}
                </Link>
              ) : full ? (
                <span className="tag-chip disabled" title={`Up to ${MAX_TAGS} tags at once`}>
                  {text}
                </span>
              ) : (
                <Link href={hrefFor(addTag(filters, tag.slug))} className="tag-chip">
                  {text}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
