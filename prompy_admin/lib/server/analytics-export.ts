import "server-only";

import { db } from "@/lib/db";

import { EXPORT_MAX_ROWS, exportCsv } from "../analytics/export";
import type { Range } from "../analytics/range";
import { SECTIONS, type Section } from "../analytics/sections";

/** The CSV, or null over the row limit. The database function checks the admin and writes the audit entry. */
export async function exportTotals(actorPrompyUserId: string, section: Section, range: Range): Promise<{ csv: string; rows: number } | null> {
  const metrics = [...SECTIONS[section]];
  const days = await db.$queryRaw<{ day: string }[]>`
    SELECT to_char("day", 'YYYY-MM-DD') AS day FROM "admin_analytics_daily"
     WHERE "metric" = 'page_views' AND "dimension" = '' AND "day" BETWEEN ${range.from}::date AND ${range.to}::date`;
  const rows = await db.$queryRaw<{ out_day: string; out_metric: string; out_dimension: string; out_label: string; out_total: bigint }[]>`
    SELECT * FROM "prompy_admin_analytics_export"(${actorPrompyUserId}, ${section}, ${range.from}::date, ${range.to}::date, ${metrics}::text[], ${EXPORT_MAX_ROWS}::int)`;
  if (rows.length > EXPORT_MAX_ROWS) return null;
  return exportCsv(
    rows.map((r) => ({ day: r.out_day, metric: r.out_metric, dimension: r.out_dimension, label: r.out_label, total: Number(r.out_total) })),
    range, metrics, new Set(days.map((d) => d.day)),
  );
}
