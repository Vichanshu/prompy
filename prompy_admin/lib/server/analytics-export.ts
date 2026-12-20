import "server-only";

import { db } from "@/lib/db";

import { EXPORT_MAX_ROWS, exportCsv } from "../analytics/export";
import type { Range } from "../analytics/range";
import { SECTIONS, type Section } from "../analytics/sections";

type Stored = { day: string; metric: string; dimension: string; label: string; total: bigint | number };
const plain = (rows: Stored[]) => rows.map((r) => ({ ...r, total: Number(r.total) }));

/**
 * The CSV, or null over the row limit. The limit counts the file's rows, filled-in ones included,
 * so it is checked on a plain read first: a refused export writes no audit entry. The database
 * function then checks the admin, writes the entry and returns the rows the file is made from.
 */
export async function exportTotals(actorPrompyUserId: string, section: Section, range: Range): Promise<{ csv: string; rows: number } | null> {
  const metrics = [...SECTIONS[section]];
  const days = await db.$queryRaw<{ day: string }[]>`
    SELECT to_char("day", 'YYYY-MM-DD') AS day FROM "admin_analytics_daily"
     WHERE "metric" = 'page_views' AND "dimension" = '' AND "day" BETWEEN ${range.from}::date AND ${range.to}::date`;
  const measured = new Set(days.map((d) => d.day));
  const build = (rows: Stored[]) => {
    const file = exportCsv(plain(rows), range, metrics, measured);
    return rows.length > EXPORT_MAX_ROWS || file.rows > EXPORT_MAX_ROWS ? null : file;
  };
  const preview = await db.$queryRaw<Stored[]>`
    SELECT to_char("day", 'YYYY-MM-DD') AS day, "metric", "dimension", "label", "total" FROM "admin_analytics_daily"
     WHERE "day" BETWEEN ${range.from}::date AND ${range.to}::date AND "metric" = ANY(${metrics}::text[])
     ORDER BY 1, 2, 3, 4 LIMIT ${EXPORT_MAX_ROWS + 1}`;
  if (!build(preview)) return null;
  const rows = await db.$queryRaw<Stored[]>`
    SELECT "out_day" AS day, "out_metric" AS metric, "out_dimension" AS dimension, "out_label" AS label, "out_total" AS total
      FROM "prompy_admin_analytics_export"(${actorPrompyUserId}, ${section}, ${range.from}::date, ${range.to}::date, ${metrics}::text[], ${EXPORT_MAX_ROWS}::int)`;
  return build(rows);
}
