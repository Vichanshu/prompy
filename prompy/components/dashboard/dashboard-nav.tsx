import Link from "next/link";
import { DASHBOARD_SECTIONS, SECTION_LABEL, sectionHref, type DashboardSection } from "@/lib/dashboard/sections";
import type { DashboardFrame } from "@/lib/server/dashboard";

/** Section links. Plain links, so every list is the server's current answer. */
export function DashboardNav({
  active,
  counts,
}: {
  active: DashboardSection | null;
  counts: DashboardFrame["counts"];
}) {
  return (
    <nav className="library-tabs" aria-label="Dashboard sections">
      <Link
        href={sectionHref(null)}
        className={active === null ? "active" : ""}
        aria-current={active === null ? "page" : undefined}
      >
        Overview
      </Link>
      {DASHBOARD_SECTIONS.map((section) => {
        const count = counts[section];
        return (
          <Link
            key={section}
            href={sectionHref(section)}
            className={active === section ? "active" : ""}
            aria-current={active === section ? "page" : undefined}
          >
            {SECTION_LABEL[section]}
            <span>
              {count.toLocaleString("en-IN")}
              <span className="sr-only"> {count === 1 ? "item" : "items"}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
