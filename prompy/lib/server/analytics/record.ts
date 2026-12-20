import "server-only";
import { randomUUID } from "node:crypto";
import { cleanEvent, EVENTS, type CleanEvent, type EventName } from "@/lib/analytics/catalog";
import { asksNotToBeTracked, isBot, readAddress, readClientInfo } from "@/lib/analytics/client-info";
import { parseRoles } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { runInBackground } from "../email";
import { logServerError } from "../log";
import { addToWindow } from "../rate-limit";
import { collectionOn, DAY_KEY, LIMITS } from "./settings";
import {
  activeHubs, listedPrompts, makeKeys, markIncomplete, storeEvents, storeFirstWeekCopy, storeMemberDay,
  storeSignupSource, utcDay, type StoredEvent,
} from "./store";

/** Shared by the browser's events (collect.ts) and the events the server sees itself (issue #102). */

export const isStaff = (viewer: { role?: string | null }) => parseRoles(viewer.role).some((role) => role !== "user");
/** A bot, an automated browser or someone who asked not to be tracked. */
export const mustSkip = (headers: Headers) => isBot(headers.get("user-agent")) || asksNotToBeTracked(headers);

const keysFor = (headers: Headers, day: string, userId: string | null) =>
  makeKeys(day, readAddress(headers), headers.get("user-agent") ?? "", userId);

export const withoutWww = (host: string | null | undefined) => host?.split(":")[0].toLowerCase().replace(/^www\./, "");

/** A field's text values across the batch. */
const textsOf = (events: CleanEvent[], key: string) =>
  events.map((event) => event.data[key]).filter((value): value is string => typeof value === "string");

/** Limits, which prompts and hubs may be named, and the write. Callers have checked who may be counted. */
export async function admitEvents(
  headers: Headers, userId: string | null, allowed: CleanEvent[], ownHosts: (string | undefined)[] = [],
): Promise<void> {
  const now = new Date();
  const day = utcDay(now);
  const keys = await keysFor(headers, day, userId);
  if ((await addToWindow(`events:m:${keys.visitorKey}`, 60, allowed.length)) > LIMITS.perVisitorMinute) return;
  if ((await addToWindow(DAY_KEY, 86_400, allowed.length)) > LIMITS.perDay) {
    await markIncomplete(day);
    return;
  }

  const [prompts, hubs] = await Promise.all([
    listedPrompts(textsOf(allowed, "promptId")),
    activeHubs(textsOf(allowed, "hubId")),
  ]);
  const events: StoredEvent[] = [];
  for (const event of allowed) {
    const data = { ...event.data };
    const { promptId, hubId, referrerHost } = data;
    if (typeof promptId === "string" && !prompts.has(promptId)) {
      // A copy or star of a prompt we may not name says nothing; a page view still counts without it.
      if (event.name !== "page_view") continue;
      delete data.promptId;
    }
    if (typeof hubId === "string" && !hubs.has(hubId)) delete data.hubId;
    if (typeof referrerHost === "string" && ownHosts.includes(referrerHost)) delete data.referrerHost;
    const isOwn = userId !== null && typeof promptId === "string" && prompts.get(promptId) === userId;
    events.push({ ...event, data, isOwn });
  }
  if (!events.length) return;
  const stored = await storeEvents(events, { now, ...keys, client: readClientInfo(headers) });
  if (!userId) return;
  if (stored.some((event) => event.name === "page_view")) await storeMemberDay(userId, day);
  if (stored.some((event) => event.name === "prompt_copied" && !event.isOwn)) await storeFirstWeekCopy(userId);
}

type ServerEvent = Extract<EventName, "star_changed" | "sign_in" | "library_action" | "prompt_submitted">;

/** Stores one event the server saw. The account's role is read here, so staff are never counted. */
export async function storeServerEvent(headers: Headers, userId: string, name: ServerEvent, data: Record<string, unknown>) {
  if (!collectionOn(process.env) || mustSkip(headers)) return;
  const event = cleanEvent({ id: randomUUID(), name, version: EVENTS[name].version, data }, "server");
  const user = event && (await db.user.findUnique({ where: { id: userId }, select: { role: true } }));
  if (event && user && !isStaff(user)) await admitEvents(headers, userId, [event]);
}

/** A server error: its page or API pattern and kind, never who hit it. */
export async function storeServerError(headers: Headers, route: string, error: "page" | "api" | "action"): Promise<void> {
  if (!collectionOn(process.env) || mustSkip(headers)) return;
  const event = cleanEvent({ id: randomUUID(), name: "server_error", version: EVENTS.server_error.version, data: { route, error } }, "server");
  if (event) await admitEvents(headers, null, [event]);
}

/** Runs after the response and swallows every failure, so analytics can never change what the caller did. */
function later(label: string, work: () => Promise<unknown>): void {
  if (!collectionOn(process.env)) return;
  runInBackground(work().catch((error: unknown) => logServerError(`analytics ${label} error`, error)), `analytics ${label}`);
}

export const recordEvent = (headers: Headers, userId: string, name: ServerEvent, data: Record<string, unknown>): void =>
  later(name, () => storeServerEvent(headers, userId, name, data));

/** Where a new account came from (issue #101): that day's first visit, or an empty row when there was none. */
export async function keepSignupSource(headers: Headers, userId: string): Promise<void> {
  if (!collectionOn(process.env) || mustSkip(headers)) return;
  const day = utcDay(new Date());
  await storeSignupSource(userId, day, (await keysFor(headers, day, null)).visitorKey);
}
export const recordSignupSource = (headers: Headers, userId: string): void =>
  later("sign-up source", () => keepSignupSource(headers, userId));
