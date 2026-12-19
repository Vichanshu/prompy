"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { adminFormAction, finish } from "@/lib/server/admin-action";
import { approveWithdrawal, payWithdrawal, rejectWithdrawal } from "@/lib/server/withdrawals";
import { approveSchema, DRAFT_COOKIE, isWithdrawalId, paySchema, rejectSchema } from "@/lib/withdrawals/rules";

/** Admins only, each with a fresh emailed code; the actor is always the signed-in person. */
const approve = adminFormAction({
  permission: "withdrawal.act",
  schema: approveSchema,
  handler: ({ target, expected }, actor) => approveWithdrawal({ actorId: actor.prompyUserId, id: target, expected: new Date(expected) }),
});
const reject = adminFormAction({
  permission: "withdrawal.act",
  schema: rejectSchema,
  handler: ({ target, expected, reason }, actor) => rejectWithdrawal({ actorId: actor.prompyUserId, id: target, expected: new Date(expected), reason }),
});
const pay = adminFormAction({
  permission: "withdrawal.act",
  schema: paySchema,
  handler: ({ target, expected, reference }, actor) => payWithdrawal({ actorId: actor.prompyUserId, id: target, expected: new Date(expected), reference }),
});

const pageOf = (formData: FormData): string => {
  const target = formData.get("target");
  if (typeof target !== "string" || !isWithdrawalId(target)) redirect("/withdrawals");
  return `/withdrawals/${target}`;
};

/** Keeps the typed value when the emailed code interrupts, so nobody retypes it or pays twice. */
async function keepDraft(result: { ok: boolean; code?: string }, page: string, formData: FormData): Promise<void> {
  const jar = await cookies();
  if (result.ok) return void jar.delete({ name: DRAFT_COOKIE, path: page });
  if (result.code !== "step_up_required") return;
  const text = (name: string, max: number) => String(formData.get(name) ?? "").slice(0, max) || undefined;
  const draft = { id: String(formData.get("target")), reference: text("reference", 64), reason: text("reason", 500) };
  jar.set(DRAFT_COOKIE, JSON.stringify(draft), { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: page, maxAge: 600 });
}

export async function approveWithdrawalAction(formData: FormData): Promise<void> {
  const page = pageOf(formData);
  finish(await approve(formData), page, "approved");
}
export async function rejectWithdrawalAction(formData: FormData): Promise<void> {
  const page = pageOf(formData);
  const result = await reject(formData);
  await keepDraft(result, page, formData);
  finish(result, page, "rejected");
}
export async function payWithdrawalAction(formData: FormData): Promise<void> {
  const page = pageOf(formData);
  const result = await pay(formData);
  await keepDraft(result, page, formData);
  finish(result, page, "paid");
}
