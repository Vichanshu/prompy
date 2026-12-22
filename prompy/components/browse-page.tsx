import Link from "next/link";
import { Suspense, type ComponentProps } from "react";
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
import { getViewerId } from "@/lib/auth/session";
import { guestSearchKey } from "@/lib/server/search/guest-key";
import { findPrompts } from "@/lib/server/browse";
import { withViewerStars } from "@/lib/server/stars";
import { SearchRateLimitError } from "@/lib/server/search/hybrid";
import { MAX_SEARCH_RESULTS } from "@/lib/search/config";
import { unindexedText } from "@/lib/search/messages";
import { ForgetResults, TrackResults, type ResultsInfo } from "@/components/analytics/track-results";
import { SearchStatus } from "@/components/browse/search-status";
import { ActiveFilters } from "@/components/browse/active-filters";
import { FilterForm } from "@/components/browse/filter-form";
import { HubChips } from "@/components/browse/hub-chips";
import { TagChips } from "@/components/browse/tag-chips";
import { Pager } from "@/components/browse/pager";
import { PromptCard } from "@/components/prompt-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ResultsSkeleton } from "@/components/browse-skeleton";

type ActiveFilterNames = ComponentProps<typeof ActiveFilters>["names"];

const TYPE_TITLES: Record<PromptType, string> = {
  prompt: "Prompts",
  skill: "Skills",
  workflow: "Workflows",
};

const resultsBand = (total: number): ResultsInfo["results"] =>
  total === 0 ? "0" : total <= 5 ? "1-5" : total <= 24 ? "6-24" : "25+";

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
  const viewerId = await getViewerId();
  const [hubs, options, chosenTags, hubTags] = await Promise.all([
    listHubs(),
    listFilterOptions(),
    getPublicTags(chosen.tags ?? []),
    fixedHub ? listPublicTags({ hub: fixedHub.slug, limit: HUB_TAG_CHIPS }) : Promise.resolve([]),
  ]);
  const sort = query.sort;
  // A new key for each search, filter, sort or page: the results column shows
  // its skeleton while the new results load, and the rest of the page stays.
  const resultsKey = JSON.stringify([basePath, query]);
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
        {/*
          Keyed by the current choices: the form's fields are uncontrolled, so
          after a chip or "clear" link changes the URL, a fresh form shows the
          new values instead of the old ones.
        */}
        <FilterForm
          key={JSON.stringify([chosen, sort])}
          basePath={basePath}
          filters={chosen}
          sort={sort}
          hubs={hubs}
          options={options}
          hubLocked={Boolean(fixedHub)}
          typeLocked={Boolean(fixedType)}
          lockedTags={lockedTags}
        />
        <Suspense key={resultsKey} fallback={<ResultsSkeleton />}>
          <BrowseResults
            query={query}
            viewerId={viewerId}
            basePath={basePath}
            chosen={chosen}
            names={{ hubs, tags: chosenTags, aiTools: options.aiTools }}
            inHub={Boolean(fixedHub)}
            inTag={Boolean(fixedTag)}
            place={fixedHub ? "hub" : fixedTag ? "tag" : fixedType === "skill" ? "skills" : fixedType === "workflow" ? "workflows" : "explore"}
          />
        </Suspense>
      </div>
    </main>
  );
}

/**
 * The results column: count, search mode, active filters, cards, pager and
 * footnote. Rendered inside a Suspense boundary so that a new search
 * re-renders only this column.
 */
async function BrowseResults({
  query,
  viewerId,
  basePath,
  chosen,
  names,
  inHub,
  inTag,
  place,
}: {
  query: BrowseQuery;
  viewerId: string | null;
  basePath: string;
  chosen: BrowseFilters;
  names: ActiveFilterNames;
  inHub: boolean;
  inTag: boolean;
  place: ResultsInfo["place"];
}) {
  const sort = query.sort;
  // A visitor without an account searches by keywords only, with their own anonymous rate limit.
  const viewer = viewerId ? { userId: viewerId } : query.filters.q ? { guestKey: await guestSearchKey() } : { guestKey: "none" };
  const found = await findPrompts(query, viewer).catch((error: unknown) => {
    if (error instanceof SearchRateLimitError) return null;
    throw error;
  });
  // Null only when this visitor sent too many searches in a minute: then the
  // column shows only the wait message, never a count or "no results".
  const rateLimited = found === null;
  const page: BrowsePageData = found
    ? { ...found, prompts: await withViewerStars(found.prompts, viewerId) }
    : { prompts: [], total: 0, nextCursor: null, prevCursor: null, hasPrevious: false };
  const used = Object.keys(chosen);
  return (
    <div className="browse-results">
      {found && used.length === 0 && <ForgetResults />}
      {found && used.length > 0 && (
        <TrackResults
          searchKey={JSON.stringify(chosen)}
          firstPage={!query.cursor && !query.searchCursor}
          info={{
            place,
            hasText: Boolean(chosen.q),
            filters: used.filter((name) => name !== "q"),
            results: resultsBand(page.total),
            mode: page.search?.mode ?? "keyword",
          }}
        />
      )}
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

      <ActiveFilters basePath={basePath} filters={chosen} sort={sort} names={names} />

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
          inHub={inHub}
          inTag={inTag}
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
