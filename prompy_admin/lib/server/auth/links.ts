import "server-only";

import { db } from "@/lib/db";

import { INVITE_TTL_HOURS, RESET_TTL_MINUTES } from "../../auth/policy";
import { evaluateAccess } from "./access";
import { staffAuth } from "./config";
import { newToken, sha256, TOKEN_PATTERN } from "./hash";

export type LinkKind = "invite" | "reset";

export type LinkPeek = { adminUserId: string; name: string; email: string } | null;

/** Read-only: is this link still usable? Used to show the form or "expired". Does not use the link up. */
export async function peekLink(token: string, kind: LinkKind): Promise<LinkPeek> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const invite = await db.adminInvite.findUnique({
    where: { tokenHash: sha256(token) },
    include: { adminUser: { select: { id: true, name: true, email: true, disabledAt: true } } },
  });
  if (!invite || invite.kind !== kind || invite.usedAt || invite.expiresAt.getTime() <= Date.now()) return null;
  if (invite.adminUser.disabledAt) return null;
  return { adminUserId: invite.adminUser.id, name: invite.adminUser.name, email: invite.adminUser.email };
}

export class LinkRefused extends Error {}

/**
 * Uses a link up and sets the password, in one transaction: either the link is
 * spent and the password changed, or neither. The password is hashed first so
 * the transaction stays short. A reset also ends every session of that login.
 * Returns the login's id and email, or null when the link is unknown, used or expired.
 */
export async function completeLink(input: {
  token: string;
  kind: LinkKind;
  password: string;
}): Promise<{ adminUserId: string; email: string } | null> {
  if (!TOKEN_PATTERN.test(input.token)) return null;
  const context = await staffAuth().$context;
  const passwordHash = await context.password.hash(input.password);
  const tokenHash = sha256(input.token);

  try {
    return await db.$transaction(async (tx) => {
      const spent = await tx.$queryRaw<{ admin_user_id: string }[]>`
        UPDATE "admin_invite" SET "used_at" = CURRENT_TIMESTAMP
         WHERE "token_hash" = ${tokenHash} AND "kind" = ${input.kind}
           AND "used_at" IS NULL AND "expires_at" > CURRENT_TIMESTAMP
        RETURNING "admin_user_id"`;
      const adminUserId = spent[0]?.admin_user_id;
      if (!adminUserId) return null;

      // Eligibility again inside the transaction: the person may have been demoted since the link was sent.
      const rows = await tx.$queryRaw<Parameters<typeof evaluateAccess>[0][]>`
        SELECT * FROM "admin_staff_access" WHERE "admin_user_id" = ${adminUserId}`;
      if (!evaluateAccess(rows[0])) throw new LinkRefused();

      const login = await tx.adminUser.findUniqueOrThrow({ where: { id: adminUserId }, select: { email: true } });
      const existing = await tx.adminAccount.findFirst({ where: { userId: adminUserId, providerId: "credential" } });
      if (existing) {
        await tx.adminAccount.update({ where: { id: existing.id }, data: { password: passwordHash } });
      } else {
        await tx.adminAccount.create({
          data: { id: crypto.randomUUID(), accountId: adminUserId, providerId: "credential", userId: adminUserId, password: passwordHash },
        });
      }
      await tx.adminUser.update({ where: { id: adminUserId }, data: { failedSignIns: 0, lockedUntil: null } });
      await tx.adminTwoFactor.updateMany({ where: { userId: adminUserId }, data: { failedVerificationCount: 0, lockedUntil: null } });
      if (input.kind === "reset") await tx.adminSession.deleteMany({ where: { userId: adminUserId } });
      return { adminUserId, email: login.email };
    });
  } catch (error) {
    if (error instanceof LinkRefused) return null;
    throw error;
  }
}

/**
 * Makes a one-hour reset link for an active staff login and returns the raw
 * token (to email). Older unused reset links are ended. Returns null when the
 * address has no usable staff login; callers must answer the same either way.
 */
export async function issueResetLink(
  email: string,
): Promise<{ token: string; adminUserId: string; name: string; email: string } | null> {
  const login = await db.adminUser.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!login || login.disabledAt) return null;
  const rows = await db.$queryRaw<Parameters<typeof evaluateAccess>[0][]>`
    SELECT * FROM "admin_staff_access" WHERE "admin_user_id" = ${login.id}`;
  if (!evaluateAccess(rows[0])) return null;

  const token = newToken();
  await db.$transaction([
    db.adminInvite.updateMany({ where: { adminUserId: login.id, kind: "reset", usedAt: null }, data: { usedAt: new Date() } }),
    db.adminInvite.create({
      data: {
        adminUserId: login.id,
        kind: "reset",
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000),
      },
    }),
  ]);
  return { token, adminUserId: login.id, name: login.name, email: login.email };
}

export { INVITE_TTL_HOURS, RESET_TTL_MINUTES };
