/**
 * The Trending rules (issue #127), pure and shared by the nightly job, the page and the tests.
 * Written down in context/decisions.md. Keep the formula simple: it has to be explainable in one
 * sentence on the page.
 */

export const PERIODS = ["week", "month"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABELS: Record<Period, string> = { week: "This week", month: "This month" };
export const PERIOD_DAYS: Record<Period, number> = { week: 7, month: 30 };

/** One new star counts three times as much as one person copying the prompt. */
export const STAR_WEIGHT = 3;
export const COPIER_WEIGHT = 1;

/**
 * A prompt is ranked only with at least this score. The viewer-days gate (5 for the week, 10 for the
 * month) is switched off for now at the owner's request: set these back to turn it on again, once
 * real analytics exist. Starting points: tune them with real data.
 */
export const MIN_SCORE = 3;
export const MIN_VIEWER_DAYS: Record<Period, number> = { week: 0, month: 0 };

/** Ranks kept per period, and rows per page of the chart. */
export const MAX_RANKED = 100;
export const PAGE_SIZE = 20;
/** The first page opens with this many poster blocks before the chart rows. */
export const POSTER_COUNT = 4;

/** Hot right now: stars in the last 48 hours, at least three, six shown, the weekly top five left out. */
export const HOT_HOURS = 48;
export const HOT_MIN_STARS = 1;
export const HOT_CANDIDATES = 12;
export const HOT_SHOWN = 6;
export const HOT_SKIP_TOP = 5;
export const HOT_CACHE_SECONDS = 3600;

/** Days of star counts kept for the little line beside each prompt. */
export const SPARK_DAYS = 14;

export const scoreOf = (stars: number, copiers: number) => STAR_WEIGHT * stars + COPIER_WEIGHT * copiers;

export const isRanked = (period: Period, input: { stars: number; copiers: number; viewers: number }) =>
  scoreOf(input.stars, input.copiers) >= MIN_SCORE && input.viewers >= MIN_VIEWER_DAYS[period];

export const parsePeriod = (value: unknown): Period =>
  typeof value === "string" && (PERIODS as readonly string[]).includes(value) ? (value as Period) : "week";

/** A page number from the address: a whole number from 1 to the last page, anything else is page 1. */
export function parsePage(value: unknown): number {
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== "string" || !/^\d{1,3}$/.test(text)) return 1;
  const page = Number(text);
  return page >= 1 && page <= Math.ceil(MAX_RANKED / PAGE_SIZE) ? page : 1;
}

export type Movement =
  | { kind: "new" }
  | { kind: "same" }
  | { kind: "up"; by: number }
  | { kind: "down"; by: number };

/** How a prompt moved since the last build on an earlier day. A prompt that was not ranked then is new. */
export function movementOf(rank: number, prevRank: number | null): Movement {
  if (prevRank === null) return { kind: "new" };
  if (prevRank === rank) return { kind: "same" };
  return prevRank > rank ? { kind: "up", by: prevRank - rank } : { kind: "down", by: rank - prevRank };
}

/** The same fact in words, for screen readers and for the badge's text. */
export function movementText(movement: Movement): string {
  switch (movement.kind) {
    case "new":
      return "New in the chart";
    case "same":
      return "No change";
    case "up":
      return `Up ${movement.by} ${movement.by === 1 ? "place" : "places"}`;
    case "down":
      return `Down ${movement.by} ${movement.by === 1 ? "place" : "places"}`;
  }
}

export type Previous = { promptId: string; rank: number; prevRank: number | null; computedOn: string };

/**
 * The rank to compare against when a period is rebuilt. The first build of a new day compares with
 * the chart as it stood; a second build the same day keeps the earlier comparison, so running the
 * job twice never turns "up 3" into "no change".
 */
export function previousRankFor(old: Previous | undefined, today: string): number | null {
  if (!old) return null;
  return old.computedOn === today ? old.prevRank : old.rank;
}

/** An SVG polyline for the star-count line: points in a width by height box, the largest value at the top. */
export function sparkPoints(values: readonly number[], width: number, height: number, pad = 3): string {
  if (values.length < 2) return "";
  const max = Math.max(...values, 1);
  const step = (width - pad * 2) / (values.length - 1);
  return values
    .map((value, index) => {
      const x = pad + index * step;
      const y = height - pad - (value / max) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** The last point of a sparkline, where the pulse sits. */
export function sparkEnd(values: readonly number[], width: number, height: number, pad = 3): { x: number; y: number } {
  const points = sparkPoints(values, width, height, pad).split(" ").pop();
  const [x, y] = (points ?? `${pad},${height - pad}`).split(",").map(Number);
  return { x, y };
}
