import type { SearchInfo } from "@/lib/discovery/types";
import { searchModeText } from "@/lib/search/messages";

/**
 * Says how a search was answered: meaning and keywords, or keywords only and
 * why. Inside the results line's live region, so screen readers hear it.
 */
export function SearchStatus({ search }: { search: SearchInfo }) {
  return (
    <span className={search.mode === "hybrid" ? "search-status" : "search-status search-status-fallback"}>
      {searchModeText(search)}
    </span>
  );
}
