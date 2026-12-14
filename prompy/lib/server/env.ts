import "server-only";

const read = (name: string) => {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
};

const isProduction = process.env.NODE_ENV === "production";

/**
 * Turns "prompy.app", "https://prompy.app/" or "https://prompy.app/x" into
 * "https://prompy.app". Returns undefined (with a warning that never prints
 * the value) when the input is not a usable URL, so a bad variable cannot
 * crash the build.
 */
function toOrigin(value: string | undefined, name: string) {
  if (!value) return undefined;
  for (const candidate of [value, `https://${value}`]) {
    try {
      const url = new URL(candidate);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // try the next form
    }
  }
  console.warn(`[prompy] ${name} is not a valid URL and was ignored.`);
  return undefined;
}

// On Vercel previews the app runs on its own deployment URL, so auth must use
// that URL rather than the production one in BETTER_AUTH_URL.
const vercelEnv = read("VERCEL_ENV");
const vercelPreviewOrigins = [
  toOrigin(read("VERCEL_BRANCH_URL"), "VERCEL_BRANCH_URL"),
  toOrigin(read("VERCEL_URL"), "VERCEL_URL"),
].filter((origin): origin is string => Boolean(origin));

const authUrl =
  vercelEnv === "preview" && vercelPreviewOrigins.length
    ? vercelPreviewOrigins[0]
    : (toOrigin(read("BETTER_AUTH_URL"), "BETTER_AUTH_URL") ??
      toOrigin(read("VERCEL_PROJECT_PRODUCTION_URL"), "VERCEL_PROJECT_PRODUCTION_URL"));

/** Central, typed access to server configuration. Never import in client code. */
export const serverEnv = {
  isProduction,
  databaseUrl: read("DATABASE_URL"),
  /** Origin of this deployment, e.g. https://prompy.app. */
  authUrl,
  authSecret: read("BETTER_AUTH_SECRET"),
  trustedOrigins: [
    ...(read("BETTER_AUTH_TRUSTED_ORIGINS") ?? "")
      .split(",")
      .map((origin) => toOrigin(origin.trim(), "BETTER_AUTH_TRUSTED_ORIGINS")),
    ...(vercelEnv === "preview" ? vercelPreviewOrigins : []),
  ].filter((origin): origin is string => Boolean(origin)),
  google:
    read("GOOGLE_CLIENT_ID") && read("GOOGLE_CLIENT_SECRET")
      ? {
          clientId: read("GOOGLE_CLIENT_ID")!,
          clientSecret: read("GOOGLE_CLIENT_SECRET")!,
        }
      : null,
  github:
    read("GITHUB_CLIENT_ID") && read("GITHUB_CLIENT_SECRET")
      ? {
          clientId: read("GITHUB_CLIENT_ID")!,
          clientSecret: read("GITHUB_CLIENT_SECRET")!,
        }
      : null,
  /** Better Auth Infra key: enables the dashboard plugin and hosted email. */
  infraApiKey: read("BETTER_AUTH_API_KEY"),
  email: {
    from: read("EMAIL_FROM"),
    resendApiKey: read("RESEND_API_KEY"),
  },
  /** Cloudinary for uploaded profile photos. Upload is switched off unless all three are set. */
  cloudinary:
    read("CLOUDINARY_CLOUD_NAME") && read("CLOUDINARY_API_KEY") && read("CLOUDINARY_API_SECRET")
      ? {
          cloudName: read("CLOUDINARY_CLOUD_NAME")!,
          apiKey: read("CLOUDINARY_API_KEY")!,
          apiSecret: read("CLOUDINARY_API_SECRET")!,
        }
      : null,
  rateLimitEnabled: read("AUTH_RATE_LIMIT") !== "off",
  /**
   * Meaning-based search through Cloudflare Workers AI. Null when either
   * value is missing; search then runs on keywords and says so.
   */
  cloudflareAi:
    read("CLOUDFLARE_ACCOUNT_ID") && read("CLOUDFLARE_AI_TOKEN")
      ? { accountId: read("CLOUDFLARE_ACCOUNT_ID")!, token: read("CLOUDFLARE_AI_TOKEN")! }
      : null,
  /** SEARCH_SEMANTIC=off switches meaning-based search off without removing keys. */
  semanticSearchDisabled: read("SEARCH_SEMANTIC") === "off",
  /** Shared secret Vercel Cron sends to the search index route. */
  cronSecret: read("CRON_SECRET"),
  /** Separate secret the admin website sends to run queued embeddings now. */
  searchAdminSecret: read("SEARCH_ADMIN_SECRET"),
  /**
   * Show seeded sample prompts (is_seed) in listings. Defaults to on in
   * development and off in production; set SHOW_SAMPLE_CONTENT=true or false.
   */
  showSampleContent: read("SHOW_SAMPLE_CONTENT")
    ? read("SHOW_SAMPLE_CONTENT") === "true"
    : !isProduction,
};
