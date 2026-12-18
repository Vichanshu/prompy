"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";

/**
 * Sidebar shell for /explore and hub/tag listings: always expanded on desktop,
 * and collapsed behind a clean toggle on narrow mobile viewports so prompt
 * results remain visible near the top.
 */
export function MobileFilterShell({
  basePath,
  activeCount,
  children,
}: {
  basePath: string;
  activeCount: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Collapse only once the toggle works; before that (or without JavaScript)
  // the GET form stays fully visible and usable.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const bodyId = useId();

  return (
    <aside className={`browse-sidebar${ready ? " is-collapsible" : ""}${open ? " is-open" : ""}`}>
      <div className="sidebar-heading">
        <span>FILTER THE ATLAS</span>
        <div className="sidebar-heading-actions">
          <Link href={basePath}>Reset</Link>
          <button
            type="button"
            className="mobile-filter-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((current) => !current)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            {open ? "Hide" : activeCount > 0 ? `Filters (${activeCount})` : "Filters"}
          </button>
        </div>
      </div>
      <div id={bodyId} className="filter-form-wrap">
        {children}
      </div>
    </aside>
  );
}
