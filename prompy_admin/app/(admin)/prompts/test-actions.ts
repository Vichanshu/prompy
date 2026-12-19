"use server";

import { redirect } from "next/navigation";

import { recordTestSchema } from "@/lib/labels/rules";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { recordTest } from "@/lib/server/tests";

/**
 * Records one test run (reviewers and admins). It goes through adminFormAction, then the
 * audited database function, which checks the actor and every rule. The tester is always
 * the signed-in person, never a form field.
 */
const record = adminFormAction({
  permission: "test.record",
  schema: recordTestSchema,
  handler: ({ target, submittedAt, model, testedOn, outcome, notes }, actor) =>
    recordTest({ actorId: actor.prompyUserId, revisionId: target, submittedAt: new Date(submittedAt), model, testedOn, outcome, notes }),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const field = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/** Done or refused: back to the page the form was on, with a notice or a fixed error key. */
export async function recordTestAction(formData: FormData): Promise<void> {
  const target = field(formData, "target");
  const promptId = field(formData, "promptId");
  const page = field(formData, "back") === "review" ? (UUID.test(target) ? `/review/${target}` : "/review") : UUID.test(promptId) ? `/prompts/${promptId}` : "/prompts";
  if (page === "/review" || page === "/prompts") redirect(page);
  const result = await record(formData);
  finish(result, page, "test_recorded");
}
