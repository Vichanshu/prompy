import { API_ROUTES, ROUTES } from "./catalog";
import { matchRoute } from "./visit";

/**
 * The page or API pattern of a failed request, from an address or a route file path such as
 * /app/prompt/[slug]/page. Never the address itself: anything unlisted is "other".
 */
export function errorRoute(path: string): string {
  const clean = path.replace(/^\/app(?=\/)/, "").replace(/\/\([^/]+\)/g, "").replace(/\/(page|route)$/, "") || "/";
  return clean.startsWith("/api/") ? matchRoute(clean, API_ROUTES) : matchRoute(clean, ROUTES);
}
