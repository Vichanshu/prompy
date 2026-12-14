import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { Overview } from "@/components/dashboard/overview";
import { requireSession } from "@/lib/auth/session";
import { getDashboardFrame, getDashboardOverview } from "@/lib/server/dashboard";

// One person's own data: never cached or shared.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your dashboard" };

export default async function DashboardPage() {
  const session = await requireSession("/dashboard");
  const [frame, overview] = await Promise.all([
    getDashboardFrame(session.user),
    getDashboardOverview(session.user.id),
  ]);
  return (
    <DashboardShell frame={frame} active={null}>
      <Overview frame={frame} overview={overview} />
    </DashboardShell>
  );
}
