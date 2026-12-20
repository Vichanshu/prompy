import "server-only";
import { addressRoute, fileRoute } from "@/lib/analytics/error-route";
import { runInBackground } from "../email";
import { logServerError } from "../log";
import { storeServerError } from "./record";
import { collectionOn } from "./settings";

type Kind = "page" | "api" | "action";

/** Never throws, and a failure here is only logged, so it cannot count itself. */
async function count(headers: Headers, route: string, kind: Kind): Promise<void> {
  try {
    await storeServerError(headers, route, kind);
  } catch (error) {
    logServerError("analytics server error count", error);
  }
}

/** For an API route that caught an error: the response does not wait for the count. */
export function recordApiError(request: Request): void {
  if (!collectionOn(process.env)) return;
  runInBackground(count(request.headers, addressRoute(new URL(request.url).pathname), "api"), "analytics server error");
}

/** For the framework's error hook, which waits. */
export async function countRequestError(
  given: Record<string, string | string[] | undefined>, routePath: string, routeType: "render" | "route" | "action",
): Promise<void> {
  if (!collectionOn(process.env)) return;
  const headers = new Headers();
  for (const [name, value] of Object.entries(given)) {
    if (value !== undefined && !name.startsWith(":")) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  await count(headers, fileRoute(routePath), routeType === "render" ? "page" : routeType === "route" ? "api" : "action");
}
