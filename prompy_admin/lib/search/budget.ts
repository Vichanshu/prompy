/**
 * The daily embedding budget as a usage bar. Pure: the percentage, the colour and the
 * wording, so the page only draws them. The cap is a copy of the main app's
 * `DAILY_EMBED_TOKEN_BUDGET`; a unit test compares it with the app's own file.
 */
export const DAILY_TOKEN_CAP = 7_000_000;

export type BudgetLevel = "calm" | "warm" | "hot" | "full";

/** Share of the cap used, 0 to 100, one decimal. Over the cap shows as 100. */
export function usedPercent(used: number, cap = DAILY_TOKEN_CAP): number {
  if (!Number.isFinite(used) || used <= 0) return 0;
  return Math.min(100, Math.round((used / cap) * 1000) / 10);
}

export const levelFor = (percent: number): BudgetLevel => (percent >= 95 ? "full" : percent >= 80 ? "hot" : percent >= 60 ? "warm" : "calm");

const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
const STOPS: { at: number; rgb: [number, number, number] }[] = [
  { at: 0, rgb: [74, 124, 89] }, // calm green
  { at: 60, rgb: [202, 138, 4] }, // amber
  { at: 80, rgb: [220, 80, 60] }, // red
  { at: 100, rgb: [153, 27, 27] }, // deep red
];

/** The fill colour, blended smoothly between the stops (green, amber, red, deep red). */
export function barColor(percent: number): string {
  const p = Math.max(0, Math.min(100, percent));
  let i = 0;
  while (i < STOPS.length - 2 && p > STOPS[i + 1].at) i += 1;
  const [from, to] = [STOPS[i], STOPS[i + 1]];
  const t = (p - from.at) / (to.at - from.at);
  return `rgb(${lerp(from.rgb[0], to.rgb[0], t)}, ${lerp(from.rgb[1], to.rgb[1], t)}, ${lerp(from.rgb[2], to.rgb[2], t)})`;
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(Math.round(tokens / 100_000) / 10).toString()}M`;
  if (tokens >= 1_000) return `${(Math.round(tokens / 100) / 10).toString()}K`;
  return String(Math.max(0, Math.round(tokens)));
}

/** The line beside the bar, and a warning line when it is nearly or completely used. */
export function budgetText(used: number, cap = DAILY_TOKEN_CAP): { summary: string; warning: string | null } {
  const percent = usedPercent(used, cap);
  const level = levelFor(percent);
  return {
    summary: `${formatTokens(used)} of ${formatTokens(cap)} estimated tokens used today (${percent}%)`,
    warning:
      level === "full" ? "Almost or completely used. Search falls back to keywords and new jobs wait until the day starts again."
      : level === "hot" ? "Getting close to the daily limit. Large re-indexes may have to wait."
      : null,
  };
}

/** Time left until the budget day (UTC) starts again, e.g. "5h 12m". */
export function untilReset(now: Date): string {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const minutes = Math.max(0, Math.floor((next - now.getTime()) / 60_000));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
