/** Query-string filters for the search pages. Pure; anything unexpected is ignored, never an error. */
export const SEARCH_TABS = ["status", "jobs", "log"] as const;
export type SearchTab = (typeof SEARCH_TABS)[number];
export const MODELS = ["qwen3-embedding-0.6b", "bge-m3"] as const;
export const JOB_STATUSES = ["pending", "running", "done", "failed"] as const;
export const OUTCOMES = ["embedded", "stale", "failed", "budget"] as const;
export const FRESHNESS = ["current", "stale"] as const;
export const SEARCH_PAGE_SIZE = 50;
export const SEARCH_MAX = 80;
export const LOG_RETENTION_DAYS = 90;

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const oneOf = <T extends string>(list: readonly T[], value: string | undefined): T | null => (value && (list as readonly string[]).includes(value) ? (value as T) : null);

export type SearchFilters = {
  tab: SearchTab; q: string | null; model: (typeof MODELS)[number] | null; fresh: (typeof FRESHNESS)[number] | null;
  job: (typeof JOB_STATUSES)[number] | null; outcome: (typeof OUTCOMES)[number] | null;
  from: Date | null; to: Date | null; fromText: string; toText: string; offset: number;
};

const day = (text: string | undefined): Date | null => {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text ? null : date;
};

export function parseSearchFilters(params: Params): SearchFilters {
  const q = first(params.q)?.trim().slice(0, SEARCH_MAX) ?? "";
  const from = day(first(params.from));
  const to = day(first(params.to));
  const offset = Number(first(params.offset));
  return {
    tab: oneOf(SEARCH_TABS, first(params.tab)) ?? "status",
    q: q.length >= 2 ? q : null,
    model: oneOf(MODELS, first(params.model)),
    fresh: oneOf(FRESHNESS, first(params.fresh)),
    job: oneOf(JOB_STATUSES, first(params.job)),
    outcome: oneOf(OUTCOMES, first(params.outcome)),
    from, to, fromText: from ? first(params.from)! : "", toText: to ? first(params.to)! : "",
    offset: Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0,
  };
}

export function searchQuery(filters: Omit<SearchFilters, "offset" | "from" | "to">, offset = 0): string {
  const query = new URLSearchParams();
  query.set("tab", filters.tab);
  for (const [key, value] of [["q", filters.q], ["model", filters.model], ["fresh", filters.fresh], ["job", filters.job], ["outcome", filters.outcome], ["from", filters.fromText], ["to", filters.toText]] as const) {
    if (value) query.set(key, value);
  }
  if (offset > 0) query.set("offset", String(offset));
  return `?${query.toString()}`;
}
