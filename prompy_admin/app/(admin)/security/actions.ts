"use server";

import { z } from "zod";

import { adminFormAction, finish } from "@/lib/server/admin-action";
import { revokeStaffSessions } from "@/lib/server/auth/staff-admin";

/**
 * Signing a staff member out everywhere from the Security page. Admins may do it for reviewers;
 * only the superadmin may for an admin, and nobody for the superadmin or themself. The page
 * hides buttons the person cannot use, but the database function decides: it checks the actor
 * and the target's role again. The actor is always the signed-in person, never a form field.
 */
const revoke = adminFormAction({
  permission: "security.revoke_sessions",
  schema: z.strictObject({ target: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }),
  handler: ({ target }, actor) => revokeStaffSessions({ actorPrompyUserId: actor.prompyUserId, targetPrompyUserId: target }),
});

export async function revokeStaffSessionsAction(formData: FormData): Promise<void> {
  finish(await revoke(formData), "/security", "signed_out");
}
