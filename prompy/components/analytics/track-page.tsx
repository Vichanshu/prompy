"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { start, visit } from "@/lib/analytics/client";
import { reportsItself } from "@/lib/analytics/visit";

const shown = (path: string) => ({
  path,
  query: window.location.search,
  referrer: document.referrer,
  host: window.location.hostname,
});

/** In the root layout while collection is on: one page view for each page shown. */
export function Analytics() {
  const path = usePathname();
  useEffect(() => {
    start();
    if (!reportsItself(path)) visit.page(shown(path));
  }, [path]);
  return null;
}

/** On the prompt and hub pages, which know the id, and on the not-found page. */
export function TrackView({ promptId, hubId, missing }: { promptId?: string; hubId?: string; missing?: boolean }) {
  const path = usePathname();
  useEffect(() => {
    if (reportsItself(path)) visit.page(shown(path), { promptId, hubId, missing });
  }, [path, promptId, hubId, missing]);
  return null;
}
