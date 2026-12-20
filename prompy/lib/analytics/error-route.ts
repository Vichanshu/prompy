import { API_ROUTES, ROUTES } from "./catalog";
import { matchRoute } from "./visit";

/**
 * The pattern of a failed request's address. Anything unlisted is "other", and the address itself
 * is never kept.
 */
export const addressRoute = (pathname: string): string =>
  matchRoute(pathname, pathname.startsWith("/api/") ? API_ROUTES : ROUTES);

/** The same, from the framework's route file path, such as /app/prompt/[slug]/page. */
export const fileRoute = (path: string): string =>
  addressRoute(path.replace(/^\/app(?=\/)/, "").replace(/\/\([^/]+\)/g, "").replace(/\/(page|route)$/, "") || "/");
