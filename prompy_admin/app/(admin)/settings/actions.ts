"use server";

import { redirect } from "next/navigation";

import { adminFormAction, finish } from "@/lib/server/admin-action";
import { setSetting } from "@/lib/server/settings";
import { parseSettingValue, settingSchema, type SETTING_NOTICES } from "@/lib/settings/rules";

/**
 * Changing a platform setting needs `settings.edit` (admin or superadmin, and a
 * fresh emailed code). One audited database function checks the actor again,
 * refuses a stale or out-of-range change and writes the audit entry.
 */
const save = adminFormAction({
  permission: "settings.edit",
  schema: settingSchema,
  handler: ({ key, value, expected }, actor) => setSetting(actor.prompyUserId, key, parseSettingValue(value), new Date(expected)),
});

export async function saveSettingAction(formData: FormData): Promise<void> {
  const result = await save(formData);
  const reset = formData.get("value") === "";
  const unchanged = result.ok && result.data.getTime() === new Date(String(formData.get("expected"))).getTime();
  const notice: keyof typeof SETTING_NOTICES = unchanged ? "setting_unchanged" : reset ? "setting_reset" : "setting_saved";
  if (!result.ok && result.code === "setting_changed") redirect("/settings?error=setting_changed");
  finish(result, "/settings", notice);
}
