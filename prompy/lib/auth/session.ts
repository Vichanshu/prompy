import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth, type AuthSession } from "./server";
import { signInHref } from "./redirect";
import { hasPermission, type Permission } from "./roles";

/** Current session for server components, deduplicated per request. */
export const getSession = cache(
  async (): Promise<AuthSession | null> =>
    auth.api.getSession({ headers: await headers() }),
);

/**
 * The signed-in person's id on a page that guests may also open, or null for a
 * guest. An account whose email is not verified yet counts as a guest, so it
 * cannot read what a guest cannot.
 */
export async function getViewerId(): Promise<string | null> {
  const session = await getSession();
  return session?.user.emailVerified ? session.user.id : null;
}

/** Page guard: sends guests to sign in and back to `returnTo` afterwards. */
export async function requireSession(returnTo: string): Promise<AuthSession> {
  const session = await getSession();
  if (!session) redirect(signInHref(returnTo));
  if (!session.user.emailVerified) redirect("/auth/verify-email");
  return session;
}

/**
 * Page guard for staff areas. Users without the permission get a 404 so the
 * existence of staff tools is not advertised.
 */
export async function requirePermission(
  permission: Permission,
  returnTo: string,
): Promise<AuthSession> {
  const session = await requireSession(returnTo);
  if (!hasPermission(session.user.role, permission)) notFound();
  return session;
}
