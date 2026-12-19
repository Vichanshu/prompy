import "server-only";
import { cleanBatch, EVENTS, MAX_BATCH_BYTES } from "@/lib/analytics/catalog";
import { auth } from "@/lib/auth/server";
import { isTrustedOrigin } from "../api";
import { readJson } from "../read-json";
import { admitEvents, isStaff, mustSkip, withoutWww } from "./record";
import { collectionOn } from "./settings";

export type Viewer = { id: string; role?: string | null; emailVerified: boolean };

async function sessionViewer(request: Request): Promise<Viewer | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user ?? null;
}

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
  if (!collectionOn(process.env) || !isTrustedOrigin(request) || mustSkip(request.headers)) return;
  const batch = cleanBatch(await readJson(request, MAX_BATCH_BYTES));
  if (!batch.length) return;

  const signedIn = await getViewer(request);
  if (signedIn && isStaff(signedIn)) return;
  const viewer = signedIn?.emailVerified ? signedIn : null;
  const allowed = batch.filter((event) => viewer || !EVENTS[event.name].membersOnly);
  if (!allowed.length) return;
  const ownHosts = [withoutWww(new URL(request.url).host), withoutWww(request.headers.get("host"))];
  await admitEvents(request.headers, viewer?.id ?? null, allowed, ownHosts);
}
