"use server";

import { redirect } from "next/navigation";

import { adminFormAction, finish } from "@/lib/server/admin-action";
import { ActionError, type ActionResult } from "@/lib/server/action-core";
import { banUser, setOfficial, signOutUser, unbanUser } from "@/lib/server/users";
import { banSchema, officialSchema, resolveExpiry, signOutSchema, unbanSchema, USER_ERRORS, type USER_NOTICES } from "@/lib/users/actions";

/**
 * Member actions, admins only, each with a fresh emailed code. Each goes through
 * adminFormAction (origin, session and role, permission, code, input, write
 * limit), then calls one database function that checks the actor and the rules
 * again and writes the audit entry. The actor is always the signed-in person.
 */
const ban = adminFormAction({
  permission: "user.ban",
  schema: banSchema,
  async handler({ target, reason, duration, until }, actor) {
    const when = resolveExpiry(duration, until, new Date());
    if ("error" in when) throw new ActionError(when.error, USER_ERRORS.user_bad_expiry);
    await banUser({ actorId: actor.prompyUserId, targetId: target, reason, expires: when.expires });
  },
});

const unban = adminFormAction({
  permission: "user.ban",
  schema: unbanSchema,
  handler: async ({ target, note, banVersion }, actor) => void (await unbanUser({ actorId: actor.prompyUserId, targetId: target, note: note || null, banVersion })),
});

const signOut = adminFormAction({
  permission: "user.sign_out",
  schema: signOutSchema,
  handler: async ({ target, reason }, actor) => void (await signOutUser({ actorId: actor.prompyUserId, targetId: target, reason: reason || null })),
});

const official = adminFormAction({
  permission: "user.set_official",
  schema: officialSchema,
  handler: async ({ target, official }, actor) => void (await setOfficial({ actorId: actor.prompyUserId, targetId: target, official: official === "true" })),
});

const idOf = (formData: FormData) => {
  const id = formData.get("target");
  return typeof id === "string" && /^[\w-]{1,64}$/.test(id) ? id : null;
};

/** Done: back to the person's page with a notice. Refused: back to where the form was, with the reason. */
function finishAt(result: ActionResult<unknown>, formData: FormData, formPage: string, notice: keyof typeof USER_NOTICES): never {
  const id = idOf(formData);
  if (!id) redirect("/users");
  if (result.ok) redirect(`/users/${id}?notice=${notice}`);
  return finish(result, formPage.replace(":id", id), notice);
}

export async function banAction(formData: FormData): Promise<void> {
  finishAt(await ban(formData), formData, "/users/:id/ban", "banned");
}
export async function unbanAction(formData: FormData): Promise<void> {
  finishAt(await unban(formData), formData, "/users/:id/unban", "unbanned");
}
export async function signOutAction(formData: FormData): Promise<void> {
  finishAt(await signOut(formData), formData, "/users/:id/sign-out", "signed_out");
}
export async function setOfficialAction(formData: FormData): Promise<void> {
  finishAt(await official(formData), formData, "/users/:id", formData.get("official") === "true" ? "official_on" : "official_off");
}
