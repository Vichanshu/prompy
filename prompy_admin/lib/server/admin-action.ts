import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { z } from "zod";

import type { Permission } from "../auth/permissions";
import { LIMITS_WRITE, STEP_UP_SECONDS } from "../auth/policy";
import { withParam } from "../redirect";
import { reportErrorKey } from "../reports/rules";
import { testErrorKey } from "../labels/rules";
import { orderErrorKey } from "../orders/rules";
import { curationErrorKey } from "../curation/rules";
import { settingErrorKey } from "../settings/rules";
import { reviewErrorKey } from "../review/decision";
import { taxonomyErrorKey } from "../taxonomy/rules";
import { userErrorKey } from "../users/actions";
import { withdrawalErrorKey } from "../withdrawals/rules";
import { staffErrorKey, STAFF_ERRORS } from "./auth/staff-admin";
import { withinLimit } from "./auth/rate-limit";
import { getStaff } from "./auth/staff";
import { authEnv } from "./env";
import { formToObject, runAction, type ActionResult, type Deps, type Spec } from "./action-core";

const realDeps: Deps = {
  async getActor() {
    const staff = await getStaff();
    return staff && { adminUserId: staff.adminUserId, prompyUserId: staff.prompyUserId, role: staff.role, sessionId: staff.sessionId, stepUpAt: staff.stepUpAt };
  },
  async getRequestOrigin() {
    const requestHeaders = await headers();
    return { origin: requestHeaders.get("origin"), fetchSite: requestHeaders.get("sec-fetch-site"), siteOrigin: authEnv().baseUrl };
  },
  allowWrite: (adminUserId) => withinLimit("admin-write", adminUserId, LIMITS_WRITE),
  mapError(error) {
    const key = reviewErrorKey(error) ?? userErrorKey(error) ?? taxonomyErrorKey(error) ?? reportErrorKey(error) ?? testErrorKey(error) ?? orderErrorKey(error) ?? withdrawalErrorKey(error) ?? curationErrorKey(error) ?? settingErrorKey(error) ?? staffErrorKey(error);
    return key === "failed" ? null : { code: key, message: STAFF_ERRORS[key] };
  },
  now: () => new Date(),
  stepUpSeconds: STEP_UP_SECONDS,
  log: (message) => console.warn(`[prompy-admin] ${message}`),
};

/**
 * Wraps one admin write. Every admin Server Action that changes anything is
 * built with this and nothing else (a unit test fails the build if a file in
 * `app/(admin)` exports a Server Action that is not).
 *
 *   export const banUser = adminAction({ permission: "user.ban", schema: z.strictObject({...}), handler });
 *
 * Call it with a plain object, or with `FormData` through `adminFormAction`.
 */
export function adminAction<S extends z.ZodType, T>(spec: Spec<S, T>) {
  return (raw: unknown): Promise<ActionResult<T>> => runAction(realDeps, spec, raw);
}

/** Same, taking a submitted form, for `<form action={...}>`. */
export function adminFormAction<S extends z.ZodType, T>(spec: Spec<S, T>) {
  return (formData: FormData): Promise<ActionResult<T>> => runAction(realDeps, spec, formToObject(formData));
}

/**
 * Turns a result into where the person goes next: sign-in when signed out, the
 * code page when a fresh code is needed, else back to `page` with a notice or
 * an error key in the query string (fixed keys only, never raw text).
 */
export function finish(result: ActionResult<unknown>, page: string, notice: string): never {
  if (result.ok) redirect(withParam(page, "notice", notice));
  if (result.code === "signed_out") redirect("/sign-in");
  if (result.code === "step_up_required") redirect(`/step-up?next=${encodeURIComponent(page)}`);
  redirect(withParam(page, "error", errorKey(result.code)));
}

const KNOWN = new Set<string>([...Object.keys(STAFF_ERRORS), "forbidden", "wrong_origin", "invalid_input", "rate_limited"]);
const errorKey = (code: string) => (KNOWN.has(code) ? code : "failed");
