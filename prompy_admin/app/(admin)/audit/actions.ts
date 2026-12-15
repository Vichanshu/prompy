"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { parseAuditFilters } from "@/lib/audit/filters";
import { ActionError } from "@/lib/server/action-core";
import { adminFormAction } from "@/lib/server/admin-action";
import { exportAudit } from "@/lib/server/audit";

/**
 * CSV export of the filtered audit log: admins only, a fresh emailed code, and
 * written to the audit log by the database function in the same statement that
 * reads the rows. The filters travel as plain text and are validated again here.
 */
const text = z.string().max(100).optional().default("");

const exportCsv = adminFormAction({
  permission: "audit.export",
  schema: z.strictObject({ actor: text, action: text, targetType: text, targetId: text, from: text, to: text }),
  async handler(input, actor) {
    const filters = parseAuditFilters(input);
    const result = await exportAudit(actor.prompyUserId, filters);
    if (!result) throw new ActionError("export_too_large", "The export is too large. Narrow the filters and try again.");
    const stamp = new Date().toISOString().slice(0, 10);
    return { csv: result.csv, rows: result.rows, name: `prompy-audit-${stamp}.csv` };
  },
});

export type ExportState = { error?: string; csv?: string; rows?: number; name?: string };

export async function exportAuditAction(_state: ExportState, formData: FormData): Promise<ExportState> {
  const result = await exportCsv(formData);
  if (result.ok) return result.data;
  if (result.code === "signed_out") redirect("/sign-in");
  if (result.code === "step_up_required") redirect("/step-up?next=/audit");
  return { error: result.error };
}
