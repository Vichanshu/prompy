import Link from "next/link";
import {
  browseHref,
  cleanTags,
  MAX_TAGS,
  PAGE_SIZE,
  SORT_LABELS,
  tagTitle,
  type BrowseFilters,
  type BrowseQuery,
} from "@/lib/discovery/query";
import type { HubSummary, PromptType, TagLink } from "@/lib/discovery/types";
import {
  getPublicTags,
  listFilterOptions,
  listHubs,
  listPublicTags,
  samplesShown,
} from "@/lib/server/discovery";
import type { BrowsePageData } from "@/lib/discovery/types";
import { requireSession } from "@/lib/auth/session";
import { findPrompts } from "@/lib/server/browse";
import { SearchRateLimitError } from "@/lib/server/search/hybrid";
import { MAX_SEARCH_RESULTS } from "@/lib/search/config";
import { unindexedText } from "@/lib/search/messages";
import { SearchStatus } from "@/components/browse/search-status";
import { ActiveFilters } from "@/components/browse/active-filters";
import { FilterForm } from "@/components/browse/filter-form";
import { HubChips } from "@/components/browse/hub-chips";
import { TagChips } from "@/components/browse/tag-chips";
import { Pager } from "@/components/browse/pager";
import { PromptCard } from "@/components/prompt-card";
import { EmptyState } from "@/components/ui/empty-state";

const TYPE_TITLES: Record<PromptType, string> = {
  prompt: "Prompts",
  skill: "Skills",
  workflow: "Workflows",
};

/** Most-used tags shown as quick filters on a hub page. */
const HUB_TAG_CHIPS = 12;

/**
 * The visitor's own filters on a route that fixes some of them. Values the
 * route sets are dropped (so links never carry a second hub or type), the
 * route's tag is not repeated, and extra tags are trimmed so the total stays
 * within MAX_TAGS.
 */
function visitorFilters(
  filters: BrowseFilters,
  fixed: { hub: boolean; type: boolean; tag?: TagLink },
): BrowseFilters {
  const result: BrowseFilters = { ...filters };
  if (fixed.hub) delete result.hub;
  if (fixed.type) delete result.type;
  if (fixed.tag) {
    const fixedSlug = fixed.tag.slug;
    const tags = (filters.tags ?? []).filter((slug) => slug !== fixedSlug).slice(0, MAX_TAGS - 1);
    if (tags.length) result.tags = tags;
    else delete result.tags;
  }
  return result;
}

/**
 * The shared listing for /explore, /hubs/[slug], /tags/[slug], /skills and
 * /workflows. `basePath` is where the filter form and page links point;
 * `fixedHub`, `fixedTag` and `fixedType` are set by the route and cannot be
 * changed from the form.
 */
export async function BrowsePage({
  basePath,
  query: requested,
  fixedHub,
  fixedTag,
  fixedType,
}: {
  basePath: string;
  query: BrowseQuery;
  fixedHub?: HubSummary;
  fixedTag?: TagLink & { aiTool: boolean };
  fixedType?: PromptType;
}) {
  // Links and the form show the visitor's own choices, not the route's fixed ones.
  const chosen = visitorFilters(requested.filters, {
    hub: Boolean(fixedHub),
    type: Boolean(fixedType),
    tag: fixedTag,
  });
  const query: BrowseQuery = {
    ...requested,
    filters: {
      ...chosen,
      ...(fixedHub ? { hub: fixedHub.slug } : {}),
      ...(fixedType ? { type: fixedType } : {}),
      ...(fixedTag ? { tags: cleanTags([fixedTag.slug, ...(chosen.tags ?? [])]) } : {}),
    },
  };
  const session = await requireSession(basePath);
  const [found, hubs, options, chosenTags, hubTags] = await Promise.all([
    findPrompts(query, { userId: session.user.id }).catch((error: unknown) => {
      if (error instanceof SearchRateLimitError) return null;
      throw error;
    }),
    listHubs(),
    listFilterOptions(),
    getPublicTags(chosen.tags ?? []),
    fixedHub ? listPublicTags({ hub: fixedHub.slug, limit: HUB_TAG_CHIPS }) : Promise.resolve([]),
  ]);
  // Null only when this visitor sent too many searches in a minute: then the
  // page shows only the wait message, never a count or "no results".
  const rateLimited = found === null;
  const page: BrowsePageData = found ?? {
    prompts: [],
    total: 0,
    nextCursor: null,
    prevCursor: null,
    hasPrevious: false,
  };
  const sort = query.sort;
  const lockedTags = fixedTag ? 1 : 0;
  const heading =
    fixedHub?.name ??
    (fixedTag
      ? tagTitle(fixedTag)
      : fixedType
        ? TYPE_TITLES[fixedType]
        : "Find your next useful prompt");
  const description =
    fixedHub?.description ??
    (fixedTag
      ? `Published prompts ${fixedTag.aiTool ? "that work with" : "tagged"} ${fixedTag.name}. Add filters to narrow them down.`
      : "Browse task-ready ideas, inspect examples, and choose a starting point that fits.");

  return (
    <main>
      <section className="page-heading site-shell">
        {fixedHub || fixedTag ? (
          <nav aria-label="Breadcrumb" className="breadcrumb">
            <Link href="/explore">Explore</Link>
            <span aria-hidden="true">/</span>
            {fixedHub ? <Link href="/hubs">Hubs</Link> : <Link href="/tags">Tags</Link>}
            <span aria-hidden="true">/</span>
            <span aria-current="page">{fixedHub?.name ?? fixedTag?.name}</span>
          </nav>
        ) : (
          <span className="eyebrow">THE DISCOVERY INDEX</span>
        )}
        <h1>
          {heading}
          <em>.</em>
        </h1>
        <p>{description}</p>
      </section>

      {fixedHub && (
        <TagChips
          label="Popular tags in this hub"
          tags={hubTags}
          basePath={basePath}
          filters={chosen}
          sort={sort}
        />
      )}

      {!fixedHub && hubs.length > 0 && (
        <HubChips
          hubs={hubs}
          basePath={basePath}
          filters={chosen}
          sort={sort}
          activeHub={chosen.hub}
        />
      )}

      <div className="site-shell browse-layout">
        <FilterForm
          basePath={basePath}
          filters={chosen}
          sort={sort}
          hubs={hubs}
          options={options}
          hubLocked={Boolean(fixedHub)}
          typeLocked={Boolean(fixedType)}
          lockedTags={lockedTags}
        />
        <div className="browse-results">
          <div className="results-top" role="status">
            {rateLimited ? (
              <span>You are searching very quickly. Wait a minute, then try again.</span>
            ) : (
              <>
                <div>
                  <strong>{page.total}</strong>{" "}
                  {page.search
                    ? `${page.search.capped ? "top matches" : page.total === 1 ? "match" : "matches"}`
                    : page.total === 1
                      ? "prompt"
                      : "prompts"}
                  {page.total > PAGE_SIZE && ` · ${SORT_LABELS[sort].toLowerCase()} first`}
                </div>
                {page.search ? (
                  <SearchStatus search={page.search} />
                ) : (
                  <span>Sorted by {SORT_LABELS[sort].toLowerCase()}</span>
                )}
              </>
            )}
          </div>

          <ActiveFilters
            basePath={basePath}
            filters={chosen}
            sort={sort}
            names={{ hubs, tags: chosenTags, aiTools: options.aiTools }}
          />

          {rateLimited ? null : page.prompts.length ? (
            <div className="prompt-grid">
              {page.prompts.map((prompt) => (
                <PromptCard key={prompt.id} prompt={prompt} />
              ))}
            </div>
          ) : (
            <NoResults
              total={page.total}
              hasFilters={Object.keys(chosen).length > 0}
              basePath={basePath}
              firstPageHref={browseHref(basePath, { filters: chosen, sort })}
              inHub={Boolean(fixedHub)}
              inTag={Boolean(fixedTag)}
            />
          )}

          {!rateLimited && <Pager page={page} basePath={basePath} filters={chosen} sort={sort} />}

          <p className="browse-footnote">
            {page.search && unindexedText(page.search) && <>{unindexedText(page.search)} </>}
            {page.search?.capped &&
              `Searches show the best ${MAX_SEARCH_RESULTS} matches; add a filter or another word to narrow them. `}
            Star counts come from real stars.
            {samplesShown() &&
              " Cards marked Sample are seeded demo content, not real creator listings."}
          </p>
        </div>
      </div>
    </main>
  );
}

function NoResults({
  total,
  hasFilters,
  basePath,
  firstPageHref,
  inHub,
  inTag,
}: {
  total: number;
  hasFilters: boolean;
  basePath: string;
  firstPageHref: string;
  inHub: boolean;
  inTag: boolean;
}) {
  if (total > 0) {
    return (
      <EmptyState
        title="This page is empty"
        description="The listing changed since this link was made. Start again from the first page."
        href={firstPageHref}
        action="First page"
      />
    );
  }
  if (hasFilters) {
    return (
      <EmptyState
        title="No matching prompts yet"
        description="Try fewer filters or a broader word, such as study, writing, or code."
        href={basePath}
        action="Clear filters"
      />
    );
  }
  return (
    <EmptyState
      title="Nothing published here yet"
      description="Published public prompts will appear here as soon as creators share them."
      href={inHub ? "/hubs" : inTag ? "/tags" : undefined}
      action={inHub ? "See other hubs" : inTag ? "See other tags" : undefined}
    />
  );
}
