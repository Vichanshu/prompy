import "server-only";
import { dash } from "@better-auth/infra";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { db } from "@/lib/db";
import { recordEvent, recordSignupSource } from "@/lib/server/analytics/record";
import { emailConfigured, runInBackground, sendAuthEmail } from "@/lib/server/email";
import { serverEnv } from "@/lib/server/env";
import { ensureProfile } from "@/lib/server/profiles";
import { ac, ADMIN_ROLES, roles } from "./roles";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const RESET_TOKEN_TTL = HOUR;
const VERIFY_TOKEN_TTL = DAY;

/** How a new session was made, for the sign_in event. An OAuth callback names its provider in the path. */
const signInMethod = (path?: string, params?: Record<string, string | undefined>) =>
  path === "/sign-in/email" || path === "/verify-email" ? "email" : path === "/callback/:id" ? params?.id : undefined;

export const auth = betterAuth({
  appName: "Prompy",
  baseURL: serverEnv.authUrl,
  secret: serverEnv.authSecret,
  // User, Session, Account, Verification and RateLimit are Prisma models in
  // prisma/schema.prisma (snake_case tables, camelCase fields).
  database: prismaAdapter(db, { provider: "postgresql" }),
  trustedOrigins: [
    ...(serverEnv.authUrl ? [serverEnv.authUrl] : []),
    ...serverEnv.trustedOrigins,
  ],

  emailAndPassword: {
    enabled: true,
    // Without a working email provider in production nobody could verify an
    // account, so registration is closed rather than pretending to send mail.
    disableSignUp: serverEnv.isProduction && !emailConfigured(),
    // Unverified accounts cannot sign in. With this on, sign-up answers the
    // same way for new and existing emails (no account enumeration).
    requireEmailVerification: true,
    autoSignIn: false,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: RESET_TOKEN_TTL,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      runInBackground(
        sendAuthEmail({
          kind: "reset-password",
          to: user.email,
          name: user.name,
          url,
          expiresInMinutes: RESET_TOKEN_TTL / MINUTE,
        }),
        "password reset email",
      );
    },
    // Keep the enumeration-protection response identical to a real sign-up
    // now that the admin plugin adds fields to the user.
    customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
      ...coreFields,
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      ...additionalFields,
      id,
    }),
  },

  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: VERIFY_TOKEN_TTL,
    sendVerificationEmail: async ({ user, url }) => {
      runInBackground(
        sendAuthEmail({
          kind: "verify-email",
          to: user.email,
          name: user.name,
          url,
          expiresInMinutes: VERIFY_TOKEN_TTL / MINUTE,
        }),
        "verification email",
      );
    },
  },

  // Each provider is enabled only when its client ID and secret are set.
  // Callback URLs: <BETTER_AUTH_URL>/api/auth/callback/google and .../github.
  socialProviders: {
    ...(serverEnv.google
      ? {
          google: {
            clientId: serverEnv.google.clientId,
            clientSecret: serverEnv.google.clientSecret,
            prompt: "select_account" as const,
          },
        }
      : {}),
    ...(serverEnv.github
      ? {
          github: {
            clientId: serverEnv.github.clientId,
            clientSecret: serverEnv.github.clientSecret,
          },
        }
      : {}),
  },

  account: {
    // Link Google or GitHub to an existing account only when the provider says
    // the email is verified and the local account verified it too. No
    // different-email links.
    accountLinking: {
      enabled: true,
      trustedProviders: [],
      allowDifferentEmails: false,
    },
    encryptOAuthTokens: true,
  },

  session: {
    expiresIn: 7 * DAY,
    updateAge: DAY,
    freshAge: DAY,
    // No cookie cache: every request validates against the database, so
    // revocation, bans and role changes take effect immediately.
    cookieCache: { enabled: false },
  },

  user: {
    deleteUser: { enabled: false },
    changeEmail: { enabled: false },
  },

  rateLimit: {
    enabled: serverEnv.rateLimitEnabled,
    storage: "database", // rate_limit table, shared across server instances
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 10 * 60, max: 5 },
      "/request-password-reset": { window: 10 * 60, max: 3 },
      "/send-verification-email": { window: 10 * 60, max: 3 },
      "/reset-password": { window: 10 * 60, max: 5 },
      "/sign-in/social": { window: 60, max: 10 },
    },
  },

  advanced: {
    useSecureCookies: serverEnv.isProduction,
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    // Better Auth skips origin checks when TEST=true is in the environment.
    // Pin them on so a stray variable can never switch CSRF protection off.
    disableOriginCheck: false,
    disableCSRFCheck: false,
  },

  databaseHooks: {
    user: {
      create: {
        after: async (user, ctx) => {
          // The public creator profile lives in Prompy's own table. If this
          // fails, it is created lazily the first time it is needed.
          await ensureProfile(user).catch((error: unknown) =>
            console.error("[prompy] profile creation failed:", error),
          );
          if (ctx?.headers) recordSignupSource(ctx.headers, user.id);
        },
      },
    },
    session: {
      create: {
        after: async (session, ctx) => {
          const method = signInMethod(ctx?.path, ctx?.params);
          if (ctx?.headers && method) recordEvent(ctx.headers, session.userId, "sign_in", { method });
        },
      },
    },
  },

  hooks: {
    // User administration lives on a separate admin site. The admin plugin is
    // enabled here for roles, bans (enforced at sign-in) and session fields,
    // but its management endpoints are not served by this app.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path.startsWith("/admin/")) {
        throw new APIError("NOT_FOUND", { message: "Not found" });
      }
    }),
  },

  plugins: [
    admin({
      ac,
      roles,
      defaultRole: "user",
      adminRoles: ADMIN_ROLES,
      bannedUserMessage:
        "This account has been suspended. Contact Prompy support if you think this is a mistake.",
    }),
    // Better Auth Infra dashboard, only when its API key is configured.
    ...(serverEnv.infraApiKey ? [dash({ apiKey: serverEnv.infraApiKey })] : []),
    nextCookies(), // must stay last
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
