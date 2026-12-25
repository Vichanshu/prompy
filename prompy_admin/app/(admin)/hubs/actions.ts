"use server";

import { redirect } from "next/navigation";

import { ActionError, type ActionResult } from "@/lib/server/action-core";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { createHub, deleteHub, resolveHubRequest, updateHub } from "@/lib/server/taxonomy";
import { hubCreateSchema, hubDeleteSchema, hubRequestResolveSchema, hubUpdateSchema, resolveHubSlug, TAXONOMY_ERRORS, type TAXONOMY_NOTICES } from "@/lib/taxonomy/rules";
import { withParam } from "@/lib/redirect";
import { hubSlugFromName } from "@/lib/taxonomy/slug";

/**
 * Hubs: adding and editing need `taxonomy.manage`; deleting also needs a fresh
 * emailed code (`taxonomy.delete`). Each goes through adminFormAction, then one
 * audited database function that checks the actor and refuses a stale change.
 */
const create = adminFormAction({
  permission: "taxonomy.manage",
  schema: hubCreateSchema,
  async handler({ slug, name, description, imageKey, sortOrder, active }, actor) {
    const resolved = resolveHubSlug(slug, hubSlugFromName(name));
    if ("error" in resolved) throw new ActionError(resolved.error, TAXONOMY_ERRORS.hub_slug_bad);
    return createHub(actor.prompyUserId, resolved.slug, { name, description, imageKey, sortOrder, active: active === "true" });
  },
});

const update = adminFormAction({
  permission: "taxonomy.manage",
  schema: hubUpdateSchema,
  handler: ({ id, expected, name, description, imageKey, sortOrder, active }, actor) =>
    updateHub(actor.prompyUserId, id, new Date(expected), { name, description, imageKey, sortOrder, active: active === "true" }),
});

const remove = adminFormAction({
  permission: "taxonomy.delete",
  schema: hubDeleteSchema,
  handler: ({ id, expected }, actor) => deleteHub(actor.prompyUserId, id, new Date(expected)),
});

const resolveRequest = adminFormAction({
  permission: "taxonomy.manage",
  schema: hubRequestResolveSchema,
  handler: ({ id, expected, decision, note }, actor) => resolveHubRequest(actor.prompyUserId, id, decision, note, new Date(expected)),
});

const UUID = /^[0-9a-f-]{36}$/i;
const idOf = (formData: FormData) => {
  const id = formData.get("id");
  return typeof id === "string" && UUID.test(id) ? id : null;
};

/** A stale change goes back to the hub's page (it reloads with the reason); a refusal to where the form was. */
function finishHub(result: ActionResult<unknown>, formData: FormData, formPage: (id: string) => string, done: string, notice: keyof typeof TAXONOMY_NOTICES): never {
  const id = idOf(formData);
  if (result.ok) redirect(done.replace(":id", id ?? ""));
  if (id && result.code === "taxonomy_changed") redirect(`/hubs/${id}?error=taxonomy_changed`);
  return finish(result, id ? formPage(id) : "/hubs", notice);
}

export async function createHubAction(formData: FormData): Promise<void> {
  const result = await create(formData);
  if (result.ok) redirect("/hubs?notice=hub_created");
  finish(result, "/hubs", "hub_created");
}
export async function updateHubAction(formData: FormData): Promise<void> {
  finishHub(await update(formData), formData, (id) => `/hubs/${id}`, "/hubs/:id?notice=hub_updated", "hub_updated");
}
export async function deleteHubAction(formData: FormData): Promise<void> {
  finishHub(await remove(formData), formData, (id) => `/hubs/${id}/delete`, "/hubs?notice=hub_deleted", "hub_deleted");
}
export async function resolveHubRequestAction(formData: FormData): Promise<void> {
  // A decline without a note is the common slip: answer it in words rather than "invalid input".
  const note = formData.get("note");
  if (formData.get("decision") === "declined" && (typeof note !== "string" || note.trim() === "")) {
    redirect(withParam("/hubs", "error", "hub_request_note_needed"));
  }
  const result = await resolveRequest(formData);
  const decision = formData.get("decision") === "accepted" ? "hub_request_accepted" : "hub_request_declined";
  finish(result, "/hubs", decision);
}
