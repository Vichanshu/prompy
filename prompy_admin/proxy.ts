import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, createNonce, NO_STORE } from "./lib/security/headers";
import { checkEnv } from "./lib/server/env-rules";

/**
 * Runs on every request except static assets. It
 *  1. stops the site (503) if the environment is unsafe, for example a
 *     preview pointed at the production database;
 *  2. gives each response a fresh CSP nonce and `Cache-Control: no-store`.
 *
 * There is no sign-in yet: staff sign-in is issue 42, and until it lands the
 * pages show no data. Do not attach a public domain before then.
 */
export function proxy(request: NextRequest) {
  const env = checkEnv(process.env);
  if (!env.ok) {
    console.error(`[prompy-admin] refusing to serve: ${env.problems.join(" ")}`);
    return new NextResponse("The admin website is not configured safely.", {
      status: 503,
      headers: { "Cache-Control": NO_STORE, "Content-Type": "text/plain; charset=utf-8" },
    });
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
