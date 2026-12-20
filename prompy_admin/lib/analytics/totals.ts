/**
 * Reading the daily totals (issues #105, #106). Pure, so tests need no database. A day without
 * totals is unmeasured, never zero: every function here keeps the two apart.
 */
import { dayText } from "../labels/rules";
import type { Period } from "./range";

export type TotalRow = { day: string; metric: string; dimension: string; label: string; total: number };
export type Point = { day: string; value: number | null };
export type Item = { label: string; total: number };

const DAY_MS = 86_400_000;

/** Days with totals. The job writes a `page_views` row for every day it builds, even with no visit. */
export const measuredDays = (rows: TotalRow[]) => new Set(rows.filter((r) => r.metric === "page_views" && r.dimension === "").map((r) => r.day));

export function daysOf(period: Period): string[] {
  const days: string[] = [];
  for (let at = period.start.getTime(); at < period.end.getTime(); at += DAY_MS) days.push(dayText(new Date(at)));
  return days;
}

const inPeriod = (period: Period, row: TotalRow) => row.day >= period.from && row.day <= period.to;

/** One value per day of the period: null for a day without totals. */
export function series(rows: TotalRow[], period: Period, metric: string, dimension = "", label = ""): Point[] {
  const measured = measuredDays(rows);
  const values = new Map<string, number>();
  for (const row of rows) if (row.metric === metric && row.dimension === dimension && row.label === label) values.set(row.day, row.total);
  return daysOf(period).map((day) => ({ day, value: measured.has(day) ? (values.get(day) ?? 0) : null }));
}

const known = (points: Point[]) => points.flatMap((p) => (p.value === null ? [] : [p.value]));

/** A number that is not a count, such as a percentile: null on a day with no row, not 0. */
export function valueSeries(rows: TotalRow[], period: Period, metric: string, dimension: string): Point[] {
  const values = new Map<string, number>();
  for (const row of rows) if (row.metric === metric && row.dimension === dimension && row.label === "") values.set(row.day, row.total);
  return daysOf(period).map((day) => ({ day, value: values.get(day) ?? null }));
}

/** The last day with a value, or null. */
export function latestDay(points: Point[]): { day: string; value: number } | null {
  const last = points.filter((p) => p.value !== null).at(-1);
  return last ? { day: last.day, value: last.value as number } : null;
}

/** The sum over measured days, or null when no day was measured. */
export function sum(points: Point[]): number | null {
  const values = known(points);
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
}

/** The average of a measured day, to one decimal, or null. */
export function dailyAverage(points: Point[]): number | null {
  const total = sum(points);
  return total === null ? null : Math.round((total / known(points).length) * 10) / 10;
}

/** The value of the last measured day, or null. */
export const latest = (points: Point[]): number | null => known(points).at(-1) ?? null;

/** Totals by label over the period, largest first. Empty when nothing was measured. */
export function breakdown(rows: TotalRow[], period: Period, metric: string, dimension: string): Item[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.metric === metric && row.dimension === dimension && inPeriod(period, row)) totals.set(row.label, (totals.get(row.label) ?? 0) + row.total);
  }
  return [...totals].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

/**
 * The period before, compared by daily average: periods rarely have the same number of measured
 * days, so their totals would mislead.
 */
export function compareNote(current: Point[], previous: Point[]): string {
  const before = dailyAverage(previous);
  if (before === null) return "No measured day in the period before to compare with";
  const now = dailyAverage(current);
  return now === null ? `${before} a day in the period before` : `${now} a day on average, ${before} in the period before`;
}

/** A share with its counts, or null when there is nothing to divide by. */
export function rate(part: number | null, whole: number | null): { value: string; note: string } | null {
  if (part === null || !whole) return null;
  return { value: `${Math.round((part / whole) * 100)}%`, note: `${part} of ${whole}` };
}

export type Cohort = { week: string; members: (number | null)[]; retained: (number | null)[] };

/**
 * Weekly sign-up groups (by their Monday) and how many were active in week 0, 1 and so on, counted
 * on the Sundays inside the period. An older group appears when it was measured in the period.
 */
export function cohorts(rows: TotalRow[], period: Period): Cohort[] {
  const byWeek = new Map<string, Cohort>();
  for (const row of rows) {
    const match = /^week_(\d{1,2})$/.exec(row.dimension);
    if (!match || !inPeriod(period, row) || (row.metric !== "retention_members" && row.metric !== "retained_members")) continue;
    let cohort = byWeek.get(row.label);
    if (!cohort) byWeek.set(row.label, (cohort = { week: row.label, members: [], retained: [] }));
    const list = row.metric === "retention_members" ? cohort.members : cohort.retained;
    const at = Number(match[1]);
    while (list.length <= at) list.push(null);
    list[at] = row.total;
  }
  return [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week));
}

export type Status = { day: string; kind: string };

export type Today = { page_views: number; visitors: number; sign_ins: number; searches: number; prompt_copies: number };
export type TodayState = "never" | "off" | "nothing" | "counted";

/**
 * Whether today's counts can be read as measured. `statuses` are oldest first. The admin site cannot
 * see the switch, and a stop is only noted by the nightly job, so a day with nothing counted is not
 * called zero.
 */
export function todayState(statuses: Status[], today: Today): TodayState {
  const last = statuses.filter((s) => s.kind === "started" || s.kind === "stopped").at(-1);
  if (!last) return "never";
  if (last.kind === "stopped") return "off";
  return Object.values(today).some((count) => count > 0) ? "counted" : "nothing";
}
export type Coverage = { since: string | null; missing: number; incomplete: string[]; measured: number };

/** How much of the period can be trusted. Today is left out: its totals are not built yet. */
export function coverage(rows: TotalRow[], statuses: Status[], period: Period, today: string): Coverage {
  const since = statuses.filter((s) => s.kind === "started").map((s) => s.day).sort()[0] ?? null;
  const measured = measuredDays(rows);
  const finished = daysOf(period).filter((day) => day < today);
  return {
    since,
    measured: finished.filter((day) => measured.has(day)).length,
    missing: finished.filter((day) => !measured.has(day)).length,
    incomplete: statuses.filter((s) => s.kind === "incomplete" && s.day >= period.from && s.day <= period.to).map((s) => s.day).sort(),
  };
}
