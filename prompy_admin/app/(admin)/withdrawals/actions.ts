"use server";

import { redirect } from "next/navigation";

import { adminFormAction, finish } from "@/lib/server/admin-action";
import { approveWithdrawal, payWithdrawal, rejectWithdrawal } from "@/lib/server/withdrawals";
import { approveSchema, isWithdrawalId, paySchema, rejectSchema } from "@/lib/withdrawals/rules";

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

export async function approveWithdrawalAction(formData: FormData): Promise<void> {
  const page = pageOf(formData);
  finish(await approve(formData), page, "approved");
}
export async function rejectWithdrawalAction(formData: FormData): Promise<void> {
  const page = pageOf(formData);
  finish(await reject(formData), page, "rejected");
}
export async function payWithdrawalAction(formData: FormData): Promise<void> {
  const page = pageOf(formData);
  finish(await pay(formData), page, "paid");
}
