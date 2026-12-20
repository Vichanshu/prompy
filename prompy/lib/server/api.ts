import "server-only";
import { auth, type AuthSession } from "@/lib/auth/server";
import { hasPermission, type Permission } from "@/lib/auth/roles";
import { recordApiError } from "./analytics/errors";
import { serverEnv } from "./env";
import { HttpError } from "./http-error";
import { logServerError } from "./log";
import { readJson } from "./read-json";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

/** JSON response that shared caches and CDNs must never store. */
export const privateJson = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: PRIVATE_HEADERS });

export const apiError = (status: number, message: string) =>
  privateJson({ error: message }, status);

export { HttpError, readJson };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function allowedOrigins(request: Request) {
  const origins = new Set(serverEnv.trustedOrigins);
  if (serverEnv.authUrl) origins.add(serverEnv.authUrl);
  else origins.add(new URL(request.url).origin);
  return origins;
}

/**
 * CSRF defence for Prompy's own API routes, on top of SameSite=Lax cookies:
 * state-changing requests must come from a trusted origin.
 */
export function isTrustedOrigin(request: Request) {
  if (SAFE_METHODS.has(request.method)) return true;
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  return allowedOrigins(request).has(origin);
}

type Handler<C> = (args: {
  request: Request;
  session: AuthSession;
  context: C;
}) => Promise<Response>;

/**
 * Wraps a route handler so it only runs for a verified, signed-in user with
 * the optional permission. Every response is marked private and uncacheable.
 */
export function withAuth<C>(
  handler: Handler<C>,
  options: { permission?: Permission } = {},
) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      if (!isTrustedOrigin(request)) return apiError(403, "Untrusted origin.");
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return apiError(401, "Sign in to continue.");
      if (!session.user.emailVerified) {
        return apiError(403, "Verify your email address to continue.");
      }
      if (
        options.permission &&
        !hasPermission(session.user.role, options.permission)
      ) {
        return apiError(403, "You do not have permission to do that.");
      }
      return await handler({ request, session, context });
    } catch (error) {
      if (error instanceof HttpError) {
        // A failed upload or payment provider is a server failure too; a 4xx is the caller's.
        if (error.status >= 500) recordApiError(request);
        return apiError(error.status, error.message);
      }
      logServerError("API error", error);
      recordApiError(request);
      return apiError(500, "Something went wrong. Try again.");
    }
  };
}
