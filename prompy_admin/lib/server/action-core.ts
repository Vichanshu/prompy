/**
 * The steps every admin action goes through, in order. Kept free of Next.js and
 * the database (they come in as `deps`) so unit tests can drive each refusal.
 * The real wiring is in `admin-action.ts`.
 */
import { z } from "zod";

import { needsStepUp, type Permission, can } from "../auth/permissions";
import type { StaffRole } from "../auth/roles";

export type ActorView = { adminUserId: string; prompyUserId: string; role: StaffRole; sessionId: string; stepUpAt: Date | null };

export type ActionFailure =
  | "signed_out"
  | "wrong_origin"
  | "forbidden"
  | "step_up_required"
  | "invalid_input"
  | "rate_limited"
  | "failed"
  | (string & {});

export type ActionResult<T> = { ok: true; data: T } | { ok: false; code: ActionFailure; error: string };

/** What a handler throws for a refusal it understands. */
export class ActionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type Deps = {
  /** The signed-in staff member right now (role read fresh), or null. */
  getActor(): Promise<ActorView | null>;
  /** The request's Origin and Sec-Fetch-Site headers, and the site's own origin. */
  getRequestOrigin(): Promise<{ origin: string | null; fetchSite: string | null; siteOrigin: string }>;
  /** Counts one write; false once the person is over the limit. */
  allowWrite(adminUserId: string): Promise<boolean>;
  /** Turns an error from the database into a short code and plain message, or null if unknown. */
  mapError(error: unknown): { code: string; message: string } | null;
  now(): Date;
  /** Seconds a confirmed code stays fresh. */
  stepUpSeconds: number;
  log(message: string): void;
};

export type Spec<S extends z.ZodType, T> = {
  permission: Permission;
  /** Unknown keys are refused: use z.strictObject. */
  schema: S;
  handler: (input: z.infer<S>, actor: ActorView) => Promise<T>;
};

const MESSAGES: Record<string, string> = {
  signed_out: "Your session has ended. Sign in again.",
  wrong_origin: "That request did not come from this site.",
  forbidden: "You do not have permission to do that.",
  step_up_required: "Confirm with an emailed code first.",
  invalid_input: "Check the form and try again.",
  rate_limited: "Too many changes in a short time. Wait a minute and try again.",
  failed: "That did not work. Try again.",
};

const fail = (code: ActionFailure, error = MESSAGES[code] ?? MESSAGES.failed): ActionResult<never> => ({ ok: false, code, error });

/** Browsers send Origin on every form post; some same-origin requests send only Sec-Fetch-Site. */
export function originAllowed(header: { origin: string | null; fetchSite: string | null; siteOrigin: string }): boolean {
  if (header.origin) return header.origin === header.siteOrigin;
  return header.fetchSite === "same-origin";
}

export async function runAction<S extends z.ZodType, T>(deps: Deps, spec: Spec<S, T>, raw: unknown): Promise<ActionResult<T>> {
  // 1. Same origin first: nothing else runs for a forged cross-site post.
  if (!originAllowed(await deps.getRequestOrigin())) return fail("wrong_origin");

  // 2. Session and the person's current role.
  const actor = await deps.getActor();
  if (!actor) return fail("signed_out");

  // 3. Permission, before the input is even looked at.
  if (!can(actor.role, spec.permission)) {
    deps.log(`refused ${spec.permission} for role ${actor.role}`);
    return fail("forbidden");
  }

  // 4. A fresh emailed code for destructive actions.
  if (needsStepUp(spec.permission)) {
    const fresh = !!actor.stepUpAt && deps.now().getTime() - actor.stepUpAt.getTime() < deps.stepUpSeconds * 1000;
    if (!fresh) return fail("step_up_required");
  }

  // 5. Input: type first, then limits, unknown keys refused.
  const parsed = spec.schema.safeParse(raw);
  if (!parsed.success) return fail("invalid_input");

  // 6. Per-person write limit, after the cheap refusals so strangers cannot burn it.
  if (!(await deps.allowWrite(actor.adminUserId))) return fail("rate_limited");

  // 7. One handler call (one database function in one transaction).
  try {
    return { ok: true, data: await spec.handler(parsed.data, actor) };
  } catch (error) {
    if (error instanceof ActionError) return fail(error.code, error.message);
    const mapped = deps.mapError(error);
    if (mapped) return fail(mapped.code, mapped.message);
    deps.log(`${spec.permission} failed: ${error instanceof Error ? error.name : "unknown error"}`);
    return fail("failed");
  }
}

/** A submitted form as a plain object: every value stays a string (or a list of strings) for the schema to judge. */
export function formToObject(data: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of data.entries()) {
    if (typeof value !== "string" || key.startsWith("$ACTION")) continue;
    const previous = out[key];
    out[key] = previous === undefined ? value : Array.isArray(previous) ? [...previous, value] : [previous, value];
  }
  return out;
}
