/**
 * The CSV of one section's daily totals (issue #107). Pure. A day without totals has a row for each
 * metric with an empty total, so "not available" is never read as 0.
 */
import { toCsv } from "../audit/csv";
import type { Period } from "./range";
import { daysOf, type TotalRow } from "./totals";

export const EXPORT_MAX_ROWS = 5_000;
const HEADER = ["day (UTC)", "metric", "breakdown", "value", "total"];
/** Metrics with no single whole-day number, so no 0 is filled in for them. */
const BROKEN_DOWN_ONLY = /^(vital_|retention_|retained_)/;

/** `measured` are the days that have totals, whether or not this section has any. */
export function exportCsv(rows: TotalRow[], period: Period, metrics: readonly string[], measured: ReadonlySet<string>): { csv: string; rows: number } {
  const byDay = new Map<string, TotalRow[]>();
  for (const row of rows) byDay.set(row.day, [...(byDay.get(row.day) ?? []), row]);
  const lines: unknown[][] = [];
  for (const day of daysOf(period)) {
    const found = byDay.get(day) ?? [];
    // Totals that are there prove the day was measured, even if the coverage read was a moment older.
    if (!measured.has(day) && !found.length) {
      for (const metric of metrics) lines.push([day, metric, "", "", ""]);
      continue;
    }
    for (const metric of metrics) {
      if (!BROKEN_DOWN_ONLY.test(metric) && !found.some((r) => r.metric === metric && r.dimension === "")) lines.push([day, metric, "", "", 0]);
    }
    for (const r of found) lines.push([day, r.metric, r.dimension, r.label, r.total]);
  }
  return { csv: toCsv(HEADER, lines), rows: lines.length };
}
