import type { ReactNode } from "react";

import { AdminShell } from "@/components/admin-shell";
import { ROLE_LABELS_FULL } from "@/lib/auth/roles";
import { navFor } from "@/lib/nav";
import { requireStaff } from "@/lib/server/auth/staff";
import { signOutAction } from "./actions";

/**
 * Every page under here needs a signed-in staff member. The proxy only checks
 * that a session cookie exists; this checks the session, the idle and 8-hour
 * limits and the person's current role in the Prompy account, on every request.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const staff = await requireStaff();
  return (
    <AdminShell items={navFor(staff.role)} person={{ name: staff.name, roleLabel: ROLE_LABELS_FULL[staff.role] }} signOut={signOutAction}>
      {children}
    </AdminShell>
  );
}
