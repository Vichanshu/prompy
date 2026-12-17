"use server";

import { redirect } from "next/navigation";

import { bulkNotice, isReportId, isReporterId } from "@/lib/reports/rules";
import { bulkDismissSchema, resolveSchema } from "@/lib/reports/rules";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { bulkDismiss, resolveReport } from "@/lib/server/reports";

/**
 * Resolving a report (reviewers and admins) and dismissing one reporter's open reports
 * in one step (admins only). Each goes through adminFormAction, then calls one audited
 * database function that checks the actor and refuses a stale change. The actor is
 * always the signed-in person, never a form field.
 */
const resolve = adminFormAction({
  permission: "report.resolve",
  schema: resolveSchema,
  handler: ({ target, status, note, expected }, actor) =>
    resolveReport({ actorId: actor.prompyUserId, reportId: target, status, note, expected: new Date(expected) }),
});

const bulk = adminFormAction({
  permission: "report.bulk_dismiss",
  schema: bulkDismissSchema,
  handler: ({ reporter, note, ids }, actor) => bulkDismiss({ actorId: actor.prompyUserId, reporterId: reporter, note, ids }),
});

const field = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/** Done: back to the queue. Stale: back to the report, reloaded. Other refusals: back to the form with the reason. */
export async function resolveReportAction(formData: FormData): Promise<void> {
  const id = field(formData, "target");
  if (!isReportId(id)) redirect("/reports");
  const result = await resolve(formData);
  const status = field(formData, "status") === "actioned" ? "actioned" : "dismissed";
  if (result.ok) redirect(`/reports?notice=${status}`);
  if (result.code === "report_stale") redirect(`/reports/${id}?error=report_stale`);
  finish(result, `/reports/${id}`, status);
}

export async function bulkDismissAction(formData: FormData): Promise<void> {
  const reporter = field(formData, "reporter");
  if (!isReporterId(reporter)) redirect("/reports");
  const result = await bulk(formData);
  if (result.ok) {
    const requested = field(formData, "ids").split(",").filter(Boolean).length;
    redirect(`/reports?notice=${bulkNotice(requested, result.data)}`);
  }
  finish(result, `/reports/reporter/${reporter}`, "bulk_dismissed");
}
