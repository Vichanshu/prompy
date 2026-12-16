/**
 * Sections of the owner's dashboard. Pure, so parsing is unit tested. The
 * dashboard never takes a user id or handle from the URL: every section reads
 * the signed-in user from the session.
 */
import type { LibraryScope } from "@/lib/library/types";

export const DASHBOARD_SECTIONS = ["private", "drafts", "published", "starred", "purchases"] as const;
export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];

export const SECTION_LABEL: Record<DashboardSection, string> = {
  private: "Private",
  drafts: "Drafts",
  published: "Published",
  starred: "Starred",
  purchases: "Purchases",
};

/** Sections that list the owner's own prompts (the rest list other people's). */
export const isOwnWorkSection = (section: DashboardSection): section is LibraryScope & DashboardSection =>
  section === "private" || section === "drafts" || section === "published";

/** Exact, lowercase section names only; anything else is a 404. */
export function parseSection(value: unknown): DashboardSection | null {
  return typeof value === "string" && (DASHBOARD_SECTIONS as readonly string[]).includes(value)
    ? (value as DashboardSection)
    : null;
}

export const DASHBOARD_HREF = "/dashboard";

export function sectionHref(section: DashboardSection | null, cursor?: string | null): string {
  const path = section ? `${DASHBOARD_HREF}/${section}` : DASHBOARD_HREF;
  return cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path;
}

/**
 * Where an old /library link goes. Its cursor is dropped: the lists changed
 * shape, so the first page is the honest answer.
 */
export function libraryRedirect(tab: unknown): string {
  if (tab === "ready") return sectionHref("drafts");
  if (tab === "published") return sectionHref("published");
  return sectionHref("private");
}

/**
 * Both sections read real rows (stars, active entitlements), so nothing is
 * ever invented. Starring is live (issue 10) and so are purchases (issue 15).
 * A flag turned back to false shows a notice instead of looking broken.
 */
export const FEATURE_LIVE = { starring: true, purchases: true } as const;
