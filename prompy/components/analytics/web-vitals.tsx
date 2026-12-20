"use client";

import { useReportWebVitals } from "next/web-vitals";
import { track } from "@/lib/analytics/client";
import { routeFor } from "@/lib/analytics/visit";

/** The page this tab loaded: speed numbers belong to it, not to pages moved to later. */
const loaded = typeof window === "undefined" ? "other" : routeFor(window.location.pathname);
const sent = new Set<string>();

/** One number of each kind per page load. A module function, so the hook is not fed the same value again. */
function report({ name, value }: { name: string; value: number }) {
  if (sent.has(name)) return;
  sent.add(name);
  track("web_vital", { route: loaded, vital: name, amount: value });
}

/** Page speed (issue #104). Rendered only while collection is on. */
export function WebVitals() {
  useReportWebVitals(report);
  return null;
}
