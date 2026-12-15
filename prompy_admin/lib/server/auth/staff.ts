import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { db } from "@/lib/db";

import { atLeast, type StaffRole } from "../../auth/roles";
import { sessionState, stepUpFresh, touchDue } from "../../auth/policy";
import { loadStaffAccess } from "./access";
import { staffAuth } from "./config";

export type Staff = {
  adminUserId: string;
  /** The Prompy account id: what audit entries and database functions use as the actor. */
  prompyUserId: string;
  name: string;
  email: string;
  role: StaffRole;
  sessionId: string;
  stepUpAt: Date | null;
};

/**
 * The signed-in staff member for this request, or null. Checks, in order: a
 * session cookie that exists in admin_session and has not expired; the 8-hour
 * limit and the 30-minute idle limit; and that the Prompy account still allows
 * staff access. A session that fails is deleted. Runs once per request.
 */
export const getStaff = cache(async (): Promise<Staff | null> => {
  const session = await staffAuth().api.getSession({ headers: await headers() });
  if (!session) return null;

  const row = await db.adminSession.findUnique({ where: { id: session.session.id } });
  if (!row) return null;

  const now = new Date();
  if (sessionState(now, row) !== "ok") {
    await db.adminSession.deleteMany({ where: { id: row.id } });
    return null;
  }

  const access = await loadStaffAccess(row.userId);
  if (!access) {
    await db.adminSession.deleteMany({ where: { id: row.id } });
    return null;
  }

  if (touchDue(now, row.lastSeenAt)) {
    await db.adminSession.updateMany({ where: { id: row.id }, data: { lastSeenAt: now } });
  }

  const user = await db.adminUser.findUnique({ where: { id: row.userId }, select: { name: true } });
  return {
    adminUserId: access.adminUserId,
    prompyUserId: access.prompyUserId,
    name: user?.name ?? access.loginEmail,
    email: access.loginEmail,
    role: access.role,
    sessionId: row.id,
    stepUpAt: row.stepUpAt,
  };
});

/** For pages and actions: the staff member, or a redirect to sign-in. Optionally a minimum role (else a 404). */
export async function requireStaff(minimum?: StaffRole): Promise<Staff> {
  const staff = await getStaff();
  if (!staff) redirect("/sign-in");
  if (minimum && !atLeast(staff.role, minimum)) notFound();
  return staff;
}

/** For risky actions: true when an emailed code was confirmed in the last 10 minutes. */
export const hasFreshCode = (staff: Staff, now: Date = new Date()): boolean => stepUpFresh(now, staff.stepUpAt);
