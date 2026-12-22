"use client";

import { useState, type ReactNode } from "react";

/**
 * Switches one part of the review page between how users see it and the exact
 * stored text. Both views are rendered on the server and passed in; this only
 * chooses which one is visible, so no text is fetched or changed here.
 */
export function FormatToggle({ label, title, scrollable = false, formatted, raw }: { label: string; title?: string; scrollable?: boolean; formatted: ReactNode; raw: ReactNode }) {
  const [view, setView] = useState<"formatted" | "raw">("formatted");
  return (
    <div className="rv-toggle">
      <div className="rv-toggle-head">
        {title ? <span className="eyebrow">{title}</span> : null}
        <div className="rv-toggle-bar" role="group" aria-label={`${label}: view`}>
          <button type="button" aria-pressed={view === "formatted"} onClick={() => setView("formatted")}>
            Formatted
          </button>
          <button type="button" aria-pressed={view === "raw"} onClick={() => setView("raw")}>
            Raw text
          </button>
        </div>
      </div>
      {scrollable ? (
        // A long output scrolls inside its own box; keyboard users can focus the box to scroll it.
        <div className="rv-body" role="region" aria-label={`${label}, scrollable`} tabIndex={0}>
          {view === "formatted" ? formatted : raw}
        </div>
      ) : (
        <div className="rv-body">{view === "formatted" ? formatted : raw}</div>
      )}
    </div>
  );
}
