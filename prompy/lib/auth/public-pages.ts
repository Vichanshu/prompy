/**
 * The pages a visitor without an account may open. Everything else needs a
 * signed-in account with a verified email (proxy.ts). A list that denies by
 * default: a new page is private until it is added here.
 *
 * Public pages show only what is public. A free prompt shows its opening
 * half until sign-in, a paid prompt shows its public preview, and owner-only
 * parts stay hidden (see lib/server/prompt-access.ts).
 */
const EXACT = new Set([
  "/",
  "/auth",
  // What is collected about visitors, which they must be able to read without an account.
  "/privacy",
  "/explore",
  "/skills",
  "/workflows",
  "/hubs",
  "/tags",
  "/creators",
  "/trending",
  // The link preview picture: brand text only.
  "/opengraph-image",
]);

const PREFIXES = [
  "/auth/",
  "/hubs/",
  "/tags/",
  "/creator/",
  "/prompt/",
  // Generated avatars: pictures drawn from a random seed, no user data, cached for a year.
  "/avatars/voxel/",
] as const;

export const isPublicPage = (pathname: string): boolean =>
  EXACT.has(pathname) || PREFIXES.some((prefix) => pathname.startsWith(prefix));
