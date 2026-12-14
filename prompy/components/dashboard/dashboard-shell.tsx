import type { ReactNode } from "react";
import type { DashboardSection } from "@/lib/dashboard/sections";
import type { DashboardFrame } from "@/lib/server/dashboard";
import { DashboardHeader } from "./dashboard-header";
import { DashboardNav } from "./dashboard-nav";

/** Header, section links and the active section. Rendered by each dashboard page. */
export function DashboardShell({
  frame,
  active,
  children,
}: {
  frame: DashboardFrame;
  active: DashboardSection | null;
  children: ReactNode;
}) {
  return (
    <main className="site-shell standard-page dashboard-page">
      <DashboardHeader frame={frame} />
      <div className="library-layout">
        <DashboardNav active={active} counts={frame.counts} />
        <div className="dashboard-main">{children}</div>
      </div>
    </main>
  );
}
