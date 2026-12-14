import Form from "next/form";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import {
  languageName,
  MAX_PRICE_FILTER,
  MAX_TAGS,
  SORT_LABELS,
  SORTS,
  type BrowseFilters,
  type BrowseSort,
  defaultSort,
} from "@/lib/discovery/query";
import type { BrowseFilterOptions, HubSummary } from "@/lib/discovery/types";

/**
 * The sidebar search and filter form. It is a GET form, so every choice ends
 * up in the URL; submitting it is a client-side navigation. `hubLocked` and `typeLocked` hide the controls a route
 * already fixes (hub pages, tag pages, /skills, /workflows).
 *
 * Tags combine: the ones already chosen ride along as hidden fields (they are
 * shown and removed through the active filter chips), and the Tag menu adds
 * one more until the limit is reached.
 */
export function FilterForm({
  basePath,
  filters,
  sort,
  hubs,
  options,
  hubLocked,
  typeLocked,
  lockedTags = 0,
}: {
  basePath: string;
  filters: BrowseFilters;
  sort: BrowseSort;
  hubs: HubSummary[];
  options: BrowseFilterOptions;
  hubLocked: boolean;
  typeLocked: boolean;
  /** Tags the route already fixes, which count towards the limit. */
  lockedTags?: number;
}) {
  const chosenTags = filters.tags ?? [];
  const canAddTag = chosenTags.length + lockedTags < MAX_TAGS;
  const addable = options.tags.filter((tag) => !chosenTags.includes(tag.slug));
  return (
    <aside className="browse-sidebar">
      <div className="sidebar-heading">
        <span>FILTER THE ATLAS</span>
        <Link href={basePath}>Reset</Link>
      </div>
      {/*
        next/form: a GET form that navigates on the client, so a search or
        filter change re-renders only what changed (the results), keeps the
        header and sidebar in place, and still works without JavaScript.
      */}
      <Form action={basePath} scroll={false} className="filter-form">
        <label className="search-field">
          <Search size={18} aria-hidden="true" />
          <input
            name="q"
            type="search"
            maxLength={100}
            defaultValue={filters.q ?? ""}
            placeholder={hubLocked ? "Search this hub" : "Describe what you need"}
            aria-label={hubLocked ? "Search this hub" : "Search prompts"}
          />
        </label>
        {/*
          "Recommended" sends no sort, so the page picks the default for the
          result: best match when there is a search, newest otherwise. Typing a
          first search therefore ranks by best match. Explicit choices stay.
        */}
        <Select
          label="Sort by"
          name="sort"
          value={sort === defaultSort(filters) ? undefined : sort}
          anyLabel={filters.q ? "Recommended (best match)" : "Recommended (newest)"}
        >
          {SORTS.filter((value) => value !== "relevance" && value !== defaultSort(filters)).map((value) => (
            <option key={value} value={value}>
              {SORT_LABELS[value]}
            </option>
          ))}
        </Select>
        {!hubLocked && (
          <Select label="Hub" name="hub" value={filters.hub} anyLabel="All hubs">
            {hubs.map((hub) => (
              <option key={hub.slug} value={hub.slug}>
                {hub.name}
              </option>
            ))}
          </Select>
        )}
        <Select label="Access" name="access" value={filters.access} anyLabel="Free & paid">
          <option value="free">Free</option>
          <option value="paid">Paid</option>
        </Select>
        <label className="price-field">
          Max price (₹)
          <input
            name="max_price"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_PRICE_FILTER}
            step={1}
            defaultValue={filters.maxPrice ?? ""}
            placeholder="Any price"
            aria-describedby="max-price-hint"
          />
          <span id="max-price-hint" className="filter-note">
            Free prompts always match.
          </span>
        </label>
        {!typeLocked && (
          <Select label="Format" name="type" value={filters.type} anyLabel="All formats">
            <option value="prompt">Prompts</option>
            <option value="skill">Skills</option>
            <option value="workflow">Workflows</option>
          </Select>
        )}
        <Select label="AI tool" name="tool" value={filters.tool} anyLabel="Any tool">
          {options.aiTools.map((tool) => (
            <option key={tool.slug} value={tool.slug}>
              {tool.name}
            </option>
          ))}
        </Select>
        <Select label="Language" name="language" value={filters.language} anyLabel="Any language">
          {options.languages.map((code) => (
            <option key={code} value={code}>
              {languageName(code)}
            </option>
          ))}
        </Select>
        {chosenTags.map((slug) => (
          <input key={slug} type="hidden" name="tag" value={slug} />
        ))}
        {canAddTag ? (
          <Select
            label={chosenTags.length || lockedTags ? "Add a tag" : "Tag"}
            name="tag"
            anyLabel={chosenTags.length || lockedTags ? "No other tag" : "Any tag"}
          >
            {addable.map((tag) => (
              <option key={tag.slug} value={tag.slug}>
                {tag.name}
              </option>
            ))}
          </Select>
        ) : (
          <p className="filter-note">
            Up to {MAX_TAGS} tags at once. Remove one above the results to pick another.
          </p>
        )}
        <button type="submit" className="button button-dark">
          Show results <ArrowRight size={16} aria-hidden="true" />
        </button>
      </Form>
    </aside>
  );
}

function Select({
  label,
  name,
  value,
  anyLabel,
  children,
}: {
  label: string;
  name: string;
  value?: string;
  /** Text of the empty "no filter" option; omit when a value is always chosen. */
  anyLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value ?? ""}>
        {anyLabel && <option value="">{anyLabel}</option>}
        {children}
      </select>
    </label>
  );
}
