"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { parseRange } from "@/lib/analytics/range";
import { SECTION_NAMES } from "@/lib/analytics/sections";
import { ActionError } from "@/lib/server/action-core";
import { adminFormAction } from "@/lib/server/admin-action";
import { exportTotals } from "@/lib/server/analytics-export";

/**
 * CSV export of one analytics page's daily totals: admins only, a fresh emailed code, and written
 * to the audit log by the database function that reads the rows. The dates are validated again here.
 */
const day = z.string().max(10);

const exportCsv = adminFormAction({
  permission: "analytics.export",
  schema: z.strictObject({ section: z.enum(SECTION_NAMES), from: day, to: day }),
  async handler(input, actor) {
    const range = parseRange({ from: input.from, to: input.to }, new Date());
    const result = await exportTotals(actor.prompyUserId, input.section, range);
    if (!result) throw new ActionError("export_too_large", "The export is over 5,000 rows. Choose fewer days.");
    return { csv: result.csv, rows: result.rows, name: `prompy-analytics-${input.section}-${range.from}-to-${range.to}.csv` };
  },
});

export type ExportState = { error?: string; csv?: string; rows?: number; name?: string };

export async function exportAnalyticsAction(_state: ExportState, formData: FormData): Promise<ExportState> {
  const section = z.enum(SECTION_NAMES).catch("overview").parse(formData.get("section"));
  const result = await exportCsv(formData);
  if (result.ok) return result.data;
  if (result.code === "signed_out") redirect("/sign-in");
  // Back to the same dates after the code. The parser only returns valid days.
  if (result.code === "step_up_required") {
    const range = parseRange({ from: String(formData.get("from")), to: String(formData.get("to")) }, new Date());
    const page = section === "overview" ? "/analytics" : `/analytics/${section}`;
    redirect(`/step-up?next=${encodeURIComponent(`${page}?from=${range.from}&to=${range.to}`)}`);
  }
  return { error: result.error };
}
