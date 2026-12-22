import "server-only";
import { after } from "next/server";
import type { BrowseQuery } from "@/lib/discovery/query";
import type { BrowsePageData } from "@/lib/discovery/types";
import { JOBS_AFTER_SEARCH } from "@/lib/search/config";
import { listPublicPrompts, samplesShown } from "./discovery";
import { searchPublicPrompts, type SearchViewer } from "./search/hybrid";
import { indexAfterSearch } from "./search/indexer";
import { semanticAvailability } from "./search/provider";

/**
 * One page of public prompts for a browse URL: hybrid search when there is a
 * query, otherwise the keyset-paged listing. Must run inside a request (page
 * or route handler), because it schedules indexing after the response.
 */
export async function findPrompts(query: BrowseQuery, viewer: SearchViewer): Promise<BrowsePageData> {
  if (!query.filters.q) return listPublicPrompts(query);
  const page = await searchPublicPrompts(query, viewer, { showSamples: samplesShown() });
  // Only an account's search schedules indexing, which spends the shared free embedding allowance.
  if (viewer.userId !== undefined && semanticAvailability() === "ready") {
    // Newly published prompts get their vectors soon after someone searches.
    after(() => indexAfterSearch(JOBS_AFTER_SEARCH));
  }
  return page;
}
