import "server-only";
import { cleanBatch, EVENTS, MAX_BATCH_BYTES, type CleanEvent } from "@/lib/analytics/catalog";
import { asksNotToBeTracked, isBot, readAddress, readClientInfo } from "@/lib/analytics/client-info";
import { parseRoles } from "@/lib/auth/roles";
import { auth } from "@/lib/auth/server";
import { isTrustedOrigin } from "../api";
import { addToWindow } from "../rate-limit";
import { readJson } from "../read-json";
import { collectionOn, DAY_KEY, LIMITS } from "./settings";
import {
  activeHubs, listedPrompts, makeKeys, markIncomplete, storeEvents, storeMemberDay, utcDay, type StoredEvent,
} from "./store";

export type Viewer = { id: string; role?: string | null; emailVerified: boolean };

async function sessionViewer(request: Request): Promise<Viewer | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user ?? null;
}

/** A field's text values across the batch. */
const textsOf = (events: CleanEvent[], key: string) =>
  events.map((event) => event.data[key]).filter((value): value is string => typeof value === "string");

const withoutWww = (host: string | null | undefined) => host?.split(":")[0].toLowerCase().replace(/^www\./, "");

/**
 * Checks and stores one request of browser events (issue #100). Nothing about
 * the visitor is taken from the body: keys, device, country and who is signed
 * in all come from the request. Throws on a bad body or a database failure; the
 * route swallows both, because tracking must never break a page.
 */
export async function collectEvents(
  request: Request,
  getViewer: (request: Request) => Promise<Viewer | null> = sessionViewer,
): Promise<void> {
  if (!collectionOn(process.env) || !isTrustedOrigin(request)) return;
  const agent = request.headers.get("user-agent") ?? "";
  if (isBot(agent) || asksNotToBeTracked(request.headers)) return;

  const batch = cleanBatch(await readJson(request, MAX_BATCH_BYTES));
  if (!batch.length) return;

  const signedIn = await getViewer(request);
  if (signedIn && parseRoles(signedIn.role).some((role) => role !== "user")) return;
  const viewer = signedIn?.emailVerified ? signedIn : null;
  const allowed = batch.filter((event) => viewer || !EVENTS[event.name].membersOnly);
  if (!allowed.length) return;

  const now = new Date();
  const day = utcDay(now);
  const keys = await makeKeys(day, readAddress(request.headers), agent, viewer?.id ?? null);
  if ((await addToWindow(`events:m:${keys.visitorKey}`, 60, allowed.length)) > LIMITS.perVisitorMinute) return;
  if ((await addToWindow(DAY_KEY, 86_400, allowed.length)) > LIMITS.perDay) {
    await markIncomplete(day);
    return;
  }

  const [prompts, hubs] = await Promise.all([
    listedPrompts(textsOf(allowed, "promptId")),
    activeHubs(textsOf(allowed, "hubId")),
  ]);
  const ownHosts = [withoutWww(new URL(request.url).host), withoutWww(request.headers.get("host"))];
  const events: StoredEvent[] = [];
  for (const event of allowed) {
    const data = { ...event.data };
    const { promptId, hubId, referrerHost } = data;
    if (typeof promptId === "string" && !prompts.has(promptId)) {
      // A copy of a prompt we may not name says nothing; a page view still counts without it.
      if (event.name === "prompt_copied") continue;
      delete data.promptId;
    }
    if (typeof hubId === "string" && !hubs.has(hubId)) delete data.hubId;
    if (typeof referrerHost === "string" && ownHosts.includes(referrerHost)) delete data.referrerHost;
    const isOwn = viewer !== null && typeof promptId === "string" && prompts.get(promptId) === viewer.id;
    events.push({ ...event, data, isOwn });
  }
  if (!events.length) return;
  await storeEvents(events, { now, ...keys, client: readClientInfo(request.headers) });
  if (viewer && events.some((event) => event.name === "page_view")) await storeMemberDay(viewer.id, day);
}
