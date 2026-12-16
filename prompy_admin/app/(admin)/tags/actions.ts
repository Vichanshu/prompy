"use server";

import { redirect } from "next/navigation";

import { ActionError } from "@/lib/server/action-core";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { deleteTag, getTag, renameTag } from "@/lib/server/taxonomy";
import { tagDeleteSchema, tagRenameSchema, TAXONOMY_ERRORS } from "@/lib/taxonomy/rules";
import { checkTagRename } from "@/lib/taxonomy/slug";

/**
 * Tags: renaming needs `taxonomy.manage` and only keeps the same web address (capital
 * letters, spacing, accents); deleting an unused tag also needs a fresh emailed code.
 * Kind never changes here.
 */
const rename = adminFormAction({
  permission: "taxonomy.manage",
  schema: tagRenameSchema,
  async handler({ id, name, expected }, actor) {
    const tag = await getTag(id);
    if (!tag) throw new ActionError("taxonomy_not_found", TAXONOMY_ERRORS.taxonomy_not_found);
    const checked = checkTagRename(tag.slug, name);
    if (!checked.ok) throw new ActionError(checked.error, TAXONOMY_ERRORS[checked.error]);
    await renameTag(actor.prompyUserId, id, checked.name, expected);
  },
});

const remove = adminFormAction({
  permission: "taxonomy.delete",
  schema: tagDeleteSchema,
  handler: ({ id, expected }, actor) => deleteTag(actor.prompyUserId, id, expected),
});

const UUID = /^[0-9a-f-]{36}$/i;
const idOf = (formData: FormData) => {
  const id = formData.get("id");
  return typeof id === "string" && UUID.test(id) ? id : null;
};

export async function renameTagAction(formData: FormData): Promise<void> {
  const result = await rename(formData);
  if (result.ok) redirect("/tags?notice=tag_renamed");
  const id = idOf(formData);
  if (id && result.code === "taxonomy_changed") redirect(`/tags/${id}?error=taxonomy_changed`);
  finish(result, id ? `/tags/${id}` : "/tags", "tag_renamed");
}
export async function deleteTagAction(formData: FormData): Promise<void> {
  const result = await remove(formData);
  if (result.ok) redirect("/tags?notice=tag_deleted");
  const id = idOf(formData);
  finish(result, id ? `/tags/${id}/delete` : "/tags", "tag_deleted");
}
