import { privateJson, readJson, withAuth } from "@/lib/server/api";
import { REPORT_MAX_BODY_BYTES } from "@/lib/reports/validation";
import { filePromptReport } from "@/lib/server/reports";

/** POST /api/me/reports: file a report on a viewable prompt the caller does not own. */
export const POST = withAuth(async ({ request, session }) => {
  const body = await readJson(request, REPORT_MAX_BODY_BYTES);
  const created = await filePromptReport(session.user.id, body);
  return privateJson(created, 201);
});
