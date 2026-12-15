import "server-only";

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";

import { db } from "@/lib/db";

import { cookieOverrides, cookieSecure } from "../../auth/cookies";
import { codeEmail } from "../../auth/email-templates";
import { OTP, PASSWORD, SESSION_MAX_SECONDS, STEP_UP_SECONDS } from "../../auth/policy";
import { authEnv } from "../env";
import { runInBackground, sendMail } from "../mail";

function build() {
  const env = authEnv();
  const secure = cookieSecure();

  return betterAuth({
    appName: "Prompy Admin",
    baseURL: env.baseUrl,
    secret: env.secret,
    // AdminUser, AdminSession, AdminAccount, AdminVerification and AdminTwoFactor
    // are Prisma models (prisma/schema.prisma, tables admin_*): separate from the
    // member tables, so neither kind of session is valid on the other site.
    database: prismaAdapter(db, { provider: "postgresql" }),
    trustedOrigins: [env.baseUrl],

    user: { modelName: "adminUser", deleteUser: { enabled: false }, changeEmail: { enabled: false } },
    account: { modelName: "adminAccount", accountLinking: { enabled: false } },
    verification: { modelName: "adminVerification" },
    session: {
      modelName: "adminSession",
      // 8 hours from sign-in and never extended: updateAge is longer than the
      // session, so it is never refreshed. The 30-minute idle limit and the
      // role check are ours (lib/server/auth/staff.ts).
      expiresIn: SESSION_MAX_SECONDS,
      updateAge: SESSION_MAX_SECONDS + 60 * 60,
      freshAge: STEP_UP_SECONDS,
      // No cookie cache: every request is checked against the database, so a
      // revoked or demoted login stops working at once.
      cookieCache: { enabled: false },
    },

    // Password sign-in only, no sign-up: logins are created by invitation.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      requireEmailVerification: false,
      minPasswordLength: PASSWORD.min,
      maxPasswordLength: PASSWORD.max,
    },

    // Limits are applied by our own wrappers (lib/server/auth/sign-in.ts), which
    // call auth.api directly: there is no public /api/auth route on this site.
    rateLimit: { enabled: false },

    advanced: {
      // Names carry the __Host- prefix in production; see lib/auth/cookies.ts.
      useSecureCookies: false,
      cookies: cookieOverrides(secure),
      defaultCookieAttributes: { httpOnly: true, secure, sameSite: "strict", path: "/" },
      ipAddress: { ipAddressHeaders: ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"] },
    },

    plugins: [
      twoFactor({
        issuer: "Prompy Admin",
        schema: { twoFactor: { modelName: "adminTwoFactor" } },
        // Emailed one-time codes only: no authenticator app, no backup codes.
        totpOptions: { disable: true },
        otpOptions: {
          digits: OTP.digits,
          period: OTP.minutes,
          storeOTP: "hashed",
          allowedAttempts: OTP.wrongCodesPerChallenge,
          sendOTP: async ({ user, otp }) => {
            // Sent after the response so the page does not wait on the mail provider.
            runInBackground(sendMail(user.email, codeEmail({ code: otp })), "sign-in code email");
          },
        },
        // The sign-in challenge lives 10 minutes; wrong codes across challenges lock the login.
        twoFactorCookieMaxAge: 10 * 60,
        accountLockout: { enabled: true, maxFailedAttempts: OTP.accountLockAfter, durationSeconds: OTP.accountLockSeconds },
      }),
      // Must stay last: it copies Better Auth's cookies into Next's response.
      nextCookies(),
    ],
  });
}

type StaffAuth = ReturnType<typeof build>;
let instance: StaffAuth | undefined;

/** Built on first use, so importing this module never needs the environment. */
export function staffAuth(): StaffAuth {
  instance ??= build();
  return instance;
}
