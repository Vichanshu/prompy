import { ROUTES } from "./catalog";

/**
 * What one open tab remembers about a visit (issue #101): the last page, and the
 * last search with its random id. Kept in memory only and gone on a full page
 * load. Pure, so it is tested without a browser; components/analytics feeds it.
 */

type Data = Record<string, unknown>;
const MAX_SEARCHES = 50;
export type Send = (name: "page_view" | "search_performed", data: Data) => void;

/** The listed pattern that a path fits, or "other". */
export function matchRoute(path: string, routes: readonly string[]): string {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
  if (clean !== "other" && routes.includes(clean) && !clean.includes("[")) return clean;
  const parts = clean.split("/");
  const match = routes.find((route) => {
    const wanted = route.split("/");
    return route.includes("[") && wanted.length === parts.length
      && wanted.every((part, at) => (part.startsWith("[") ? parts[at] !== "" : part === parts[at]));
  });
  return match ?? "other";
}

/** The page pattern of a path, such as /prompt/[slug]. Never the address itself. */
export const routeFor = (path: string): string => matchRoute(path, ROUTES);

/** Pages with a part in the address report themselves: only they know what was shown, or that nothing is there. */
export const reportsItself = (path: string) => routeFor(path).includes("[");

const campaign = (params: URLSearchParams) => {
  const tags: Data = { utmSource: params.get("utm_source"), utmMedium: params.get("utm_medium"), utmCampaign: params.get("utm_campaign") };
  return Object.values(tags).some(Boolean) ? tags : null;
};

/** The page a visitor wanted when they were sent to sign in. Only its pattern and campaign tags are read. */
function wanted(params: URLSearchParams) {
  const next = params.get("next");
  if (!next?.startsWith("/") || next.startsWith("//")) return null;
  try {
    const url = new URL(next, "http://prompy.invalid");
    return { route: routeFor(url.pathname), campaign: campaign(url.searchParams) };
  } catch {
    return null;
  }
}

/** The host of the site a visitor came from, when it is another site. */
function otherHost(referrer: string, ownHost: string) {
  try {
    const { protocol, hostname } = new URL(referrer);
    return protocol.startsWith("http") && hostname !== ownHost ? hostname : null;
  } catch {
    return null;
  }
}

export type Shown = { path: string; query: string; referrer: string; host: string };

export function createVisit(send: Send, newId: () => string = () => crypto.randomUUID()) {
  let last: { path: string; route: string } | null = null;
  /** Each search of this tab by key, with its id, or null when it was not counted. */
  const searches = new Map<string, string | null>();
  let search: { id: string | null; path: string } | null = null;

  return {
    /** A page is shown. The same page again (a re-render, new filters) is not a new view. */
    page(shown: Shown, about: { promptId?: string; hubId?: string; missing?: boolean } = {}) {
      if (last?.path === shown.path) return;
      const route = about.missing ? "other" : routeFor(shown.path);
      const params = new URLSearchParams(shown.query);
      const next = route.startsWith("/auth") ? wanted(params) : null;
      const data: Data = { route, promptId: about.promptId, hubId: about.hubId, intended: next?.route };
      if (last) {
        data.from = last.route;
        if (route === "/prompt/[slug]" && search?.id && search.path === last.path) data.searchId = search.id;
      } else {
        // Only the first page of a visit says where the visitor came from.
        data.referrerHost = otherHost(shown.referrer, shown.host);
        Object.assign(data, campaign(params) ?? next?.campaign);
      }
      last = { path: shown.path, route };
      send("page_view", data);
    },

    /**
     * Search results are shown. `key` is the search without its page or order, and
     * stays in memory. The next page, or coming back, is the same search;
     * `reloaded` (the tab was refreshed on these results) sends nothing.
     */
    results(shown: { key: string; path: string; firstPage: boolean; reloaded: boolean }, data: Data) {
      const key = `${shown.path}\n${shown.key}`;
      if (!searches.has(key)) {
        let id: string | null = null;
        try {
          if (shown.firstPage && !shown.reloaded) id = newId();
        } catch {
          // An old browser or an insecure page: the search is not counted.
        }
        if (searches.size >= MAX_SEARCHES) searches.clear();
        searches.set(key, id);
        if (id) send("search_performed", { ...data, searchId: id });
      }
      search = { id: searches.get(key) ?? null, path: shown.path };
    },

    /** The page no longer shows search results, so a prompt opened now did not come from a search. */
    noResults() {
      search = null;
    },
  };
}
