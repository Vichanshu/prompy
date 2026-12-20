"use server";

import { redirect } from "next/navigation";

import { buildTags } from "@/lib/curation/tags";
import { CURATION_ERRORS, curationErrorKey, nextAfter, noticeForAction, publishSchema, reopenSchema, cardSchema } from "@/lib/curation/rules";
import { withParam } from "@/lib/redirect";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { ActionError, type ActionResult } from "@/lib/server/action-core";
import { decide, getItem, publishAccepted, saveEdits } from "@/lib/server/curation";

/**
 * The curation screen's writes. Each runs through adminFormAction (origin, session and role, the
 * permission, input, write limit) and then calls database functions that check the person again,
 * refuse a page that is out of date, and write the audit entry. The reviewer is always the
 * signed-in person. Tags are rebuilt on the server from what the database holds plus the choices
 * made on the card, so the browser cannot invent a tag entry.
 */
const card = adminFormAction({
  permission: "curation.review",
  schema: cardSchema,
  async handler(input, actor) {
    const item = await getItem(input.itemId);
    if (!item) throw new ActionError("curation_not_found", CURATION_ERRORS.curation_not_found);
    // A published or rejected prompt is read-only here; a rejected one is put back in the queue first.
    if (item.status === "published" || item.status === "rejected") throw new ActionError("curation_stale", CURATION_ERRORS.curation_stale);

    const tags = buildTags({ all: item.tags, keepSlugs: input.keepTag, picked: input.pickTag, typed: input.typedTags });
    if ("error" in tags) throw new ActionError(tags.error, CURATION_ERRORS[tags.error]);
    const tools = buildTags({ all: item.aiTools, keepSlugs: input.keepTool, picked: input.pickTool, typed: input.typedTools });
    if ("error" in tools) throw new ActionError(tools.error, CURATION_ERRORS[tools.error]);

    // One database call: the edits and the decision commit together under one lock, so nothing is half done.
    const edit = {
      actorId: actor.prompyUserId, itemId: input.itemId, expected: new Date(input.expected), title: input.title, about: input.about,
      text: input.body, exampleInput: input.exampleInput, exampleOutput: input.exampleOutput, hubId: input.hubId, language: input.language,
      bestModel: input.bestModel, usage: input.usage, requirements: input.requirements, limitations: input.limitations, credit: input.credit,
      tags: tags.tags, aiTools: tools.tags, decision: input.action === "save" ? undefined : input.action, note: input.note,
    };
    try {
      await saveEdits(edit);
    } catch (error) {
      // A refused decision rolled the edits back with it. When it was only missing a hub or About, keep
      // what the reviewer typed (as a plain save) so they can finish and press the button again.
      if (curationErrorKey(error) === "curation_incomplete" && edit.decision) {
        await saveEdits({ ...edit, decision: undefined, note: undefined }).catch(() => {});
      }
      throw error;
    }
    return { action: input.action, itemId: input.itemId, view: input.view, source: input.source };
  },
});

const reopen = adminFormAction({
  permission: "curation.review",
  schema: reopenSchema,
  async handler({ itemId, expected }, actor) {
    await decide({ actorId: actor.prompyUserId, itemId, decision: "pending", note: "", expected: new Date(expected) });
    return { itemId };
  },
});

const publish = adminFormAction({
  permission: "curation.publish",
  schema: publishSchema,
  handler: ({ ownerId, limit }, actor) => publishAccepted({ actorId: actor.prompyUserId, ownerId, limit }),
});

const idOf = (formData: FormData) => {
  const id = formData.get("itemId");
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
};

/** A refused save goes back to the same card (it reloads with the reason); a done one goes to the next card. */
export async function cardAction(formData: FormData): Promise<void> {
  const result = await card(formData);
  const id = idOf(formData);
  const here = id ? `/curation?item=${id}` : "/curation";
  if (result.ok) redirect(withParam(nextAfter(result.data.action, result.data.itemId, result.data.view, result.data.source), "notice", noticeForAction(result.data.action)));
  finish(result, here, "saved");
}

export async function reopenAction(formData: FormData): Promise<void> {
  const result = await reopen(formData);
  const id = idOf(formData);
  if (result.ok) redirect(withParam(`/curation?item=${result.data.itemId}`, "notice", "reopened"));
  finish(result, id ? `/curation?item=${id}` : "/curation", "reopened");
}

export async function publishAction(formData: FormData): Promise<void> {
  const result: ActionResult<{ published: number; failed: number }> = await publish(formData);
  const page = "/curation/batch?status=accepted";
  if (result.ok) {
    const { published, failed } = result.data;
    redirect(withParam(page, "notice", published === 0 && failed === 0 ? "nothing_to_publish" : published === 0 ? "publish_all_failed" : failed > 0 ? "published_some" : "published"));
  }
  finish(result, page, "published");
}
