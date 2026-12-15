import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { can } from "@/lib/auth/permissions";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { requireStaff } from "@/lib/server/auth/staff";

export default async function OverviewPage() {
  const staff = await requireStaff();
  if (!can(staff.role, "overview.view")) notFound();
  return (
    <EmptyState eyebrow="STAFF" title={`Signed in as ${staff.name}`}>
      You are signed in as {ROLE_LABELS[staff.role]}. The admin pages are still to come, so this site shows no
      Prompy data yet.
    </EmptyState>
  );
}
