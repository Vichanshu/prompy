import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, createNonce, NO_STORE } from "./lib/security/headers";
import { sessionCookieName } from "./lib/auth/cookies";
import { checkEnv } from "./lib/server/env-rules";

/**
 * Runs on every request except static assets. It
 *  1. stops the site (503) if the environment is unsafe, for example a
 *     preview pointed at the production database;
 *  2. gives each response a fresh CSP nonce and `Cache-Control: no-store`.
 *
 *  3. sends anyone without a staff session cookie to /sign-in. This is only a
 *     quick, optimistic check that the cookie exists: the real check (the
 *     session in the database, the idle and 8-hour limits, and the person's
 *     current role) runs in the signed-in layout and in every Server Action.
 *
 * Do not attach a public domain before the permission checks of issue 43 land.
 */

/** Pages a signed-out person may open. */
const PUBLIC_PATHS = [/^\/sign-in(\/|$)/, /^\/invite\/[^/]+$/, /^\/reset\/[^/]+$/, /^\/forgot-password$/, /^\/robots\.txt$/];
const isPublic = (pathname: string) => PUBLIC_PATHS.some((pattern) => pattern.test(pathname));
export function proxy(request: NextRequest) {
  const env = checkEnv(process.env);
  if (!env.ok) {
    console.error(`[prompy-admin] refusing to serve: ${env.problems.join(" ")}`);
    return new NextResponse("The admin website is not configured safely.", {
      status: 503,
      headers: { "Cache-Control": NO_STORE, "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const { pathname, search } = request.nextUrl;
  if (!isPublic(pathname) && !request.cookies.has(sessionCookieName())) {
    const target = new URL("/sign-in", request.url);
    if (pathname !== "/") target.searchParams.set("next", `${pathname}${search}`.slice(0, 200));
    return NextResponse.redirect(target, { headers: { "Cache-Control": NO_STORE } });
  }

  const nonce = createNonce();
  const csp = buildCsp({ nonce, isDevelopment: process.env.NODE_ENV === "development" });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", NO_STORE);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
