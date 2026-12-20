import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth/server";
import { safeRedirect, signInHref } from "@/lib/auth/redirect";

/**
 * Site-wide sign-in gate. Only the landing page, the /auth pages (sign in,
 * register, password reset, email verification) and generated avatar images
 * are public. Every other page
 * needs a signed-in account with a verified email: guests are redirected to
 * /auth and sent back afterwards. Prompy's API routes answer 401 instead of
 * redirecting, and also check the session themselves (lib/server/api.ts).
 */
const isPublicPage = (pathname: string) =>
  pathname === "/" ||
  pathname === "/auth" ||
  // What is collected about visitors, which they must be able to read without an account.
  pathname === "/privacy" ||
  // The link preview picture: brand text only.
  pathname === "/opengraph-image" ||
  pathname.startsWith("/auth/") ||
  // Generated avatars: pictures drawn from a random seed, no user data, cached for a year.
  pathname.startsWith("/avatars/voxel/");

/**
 * Called by Vercel Cron, not by people. The route itself checks CRON_SECRET
 * and answers 404 without it.
 */
const CRON_ROUTES = new Set(["/api/internal/search-index", "/api/internal/payment-check", "/api/internal/analytics-daily"]);
const isCronRoute = (pathname: string) => CRON_ROUTES.has(pathname);

/**
 * Payment gateways post webhooks here. They are not users, so there is no
 * session; the route verifies the gateway's signature on the raw body instead
 * and answers 400 without one (app/api/webhooks/[provider]/route.ts).
 */
const isWebhookRoute = (pathname: string) => pathname.startsWith("/api/webhooks/");

/**
 * Page-view and other analytics events from the browser, signed in or not
 * (docs/analytics.md). This exact path only; the route checks the origin and
 * always answers 204 with no body.
 */
const isEventsRoute = (pathname: string) => pathname === "/api/events";

/** Sign-in pages that a signed-in visitor should skip. */
const SIGN_IN_PAGES = new Set(["/auth", "/auth/register", "/auth/forgot-password"]);

export async function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  if (isPublicPage(pathname) && !SIGN_IN_PAGES.has(pathname)) return NextResponse.next();
  if (isCronRoute(pathname) || isWebhookRoute(pathname) || isEventsRoute(pathname)) return NextResponse.next();

  const session = await auth.api.getSession({ headers: request.headers });
  const signedIn = Boolean(session?.user.emailVerified);

  if (SIGN_IN_PAGES.has(pathname)) {
    return signedIn
      ? NextResponse.redirect(new URL(safeRedirect(searchParams.get("next")), request.url))
      : NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    if (!signedIn) {
      return NextResponse.json(
        { error: "Sign in to continue." },
        { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } },
      );
    }
    return NextResponse.next();
  }

  if (!session || !signedIn) {
    // Signed in but unverified: finish verification first.
    const target = session ? "/auth/verify-email" : signInHref(pathname + search);
    return NextResponse.redirect(new URL(target, request.url));
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export const config = {
  matcher: [
    // Everything except Better Auth's own endpoints (they handle their own
    // access rules), Next.js internals and static files with an extension.
    "/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
