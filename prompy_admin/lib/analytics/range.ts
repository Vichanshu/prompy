/**
 * The date range of an analytics page: 7, 30 or 90 UTC days including today, or a custom range.
 * Pure, so tests need no database. A range is compared with the same number of days before it.
 */
import { dayText, isRealDay } from "../labels/rules";
import { utcDayStart } from "../overview/rules";

export const PRESETS = [7, 30, 90] as const;
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 366;

/** `start` is included and `end` is not. `from` and `to` are the first and last day shown. */
export type Period = { from: string; to: string; start: Date; end: Date };
export type Range = Period & { days: number; preset: (typeof PRESETS)[number] | null; previous: Period; includesToday: boolean; problem: string | null };

const DAY_MS = 86_400_000;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const dayStart = (day: string): Date => new Date(`${day}T00:00:00.000Z`);
const period = (start: Date, days: number): Period => {
  const end = new Date(start.getTime() + days * DAY_MS);
  return { from: dayText(start), to: dayText(new Date(end.getTime() - DAY_MS)), start, end };
};

function build(start: Date, days: number, now: Date, preset: Range["preset"], problem: string | null): Range {
  const current = period(start, days);
  return { ...current, days, preset, previous: period(new Date(start.getTime() - days * DAY_MS), days), includesToday: current.to === dayText(now), problem };
}
const lastDays = (days: (typeof PRESETS)[number], now: Date, problem: string | null = null) => build(utcDayStart(now, days - 1), days, now, days, problem);

/** Reads `days` or `from` and `to`. A range that cannot be used falls back to 30 days and says why. */
export function parseRange(params: Record<string, string | string[] | undefined>, now: Date): Range {
  const from = first(params.from);
  const to = first(params.to);
  if (from || to) {
    const today = dayText(now);
    const last = to || today;
    if (!from || !isRealDay(from) || !isRealDay(last) || from < "2000-01-01") return lastDays(DEFAULT_DAYS, now, "Choose a real start and end day.");
    if (from > last) return lastDays(DEFAULT_DAYS, now, "The start day must not be after the end day.");
    if (last > today) return lastDays(DEFAULT_DAYS, now, "The end day cannot be in the future.");
    const days = Math.round((dayStart(last).getTime() - dayStart(from).getTime()) / DAY_MS) + 1;
    if (days > MAX_DAYS) return lastDays(DEFAULT_DAYS, now, `A range can be at most ${MAX_DAYS} days.`);
    return build(dayStart(from), days, now, null, null);
  }
  const preset = PRESETS.find((days) => String(days) === first(params.days));
  return lastDays(preset ?? DEFAULT_DAYS, now);
}

/** Every day of the range in order, with 0 for a day that has no row. */
export function fillDays<T extends { day: string }>(range: Period, rows: T[], empty: Omit<T, "day">): T[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const out: T[] = [];
  for (let at = range.start.getTime(); at < range.end.getTime(); at += DAY_MS) {
    const day = dayText(new Date(at));
    out.push(byDay.get(day) ?? ({ ...empty, day } as T));
  }
  return out;
}

/** The change from the period before, in counts: a percentage of a small number misleads. */
export function changeText(current: number, previous: number): string {
  const diff = current - previous;
  if (diff === 0) return `same as the period before (${previous})`;
  return `${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} than the period before (${previous})`;
}

/** A length of time in plain words, or null when nothing was measured. */
export function durationText(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}
