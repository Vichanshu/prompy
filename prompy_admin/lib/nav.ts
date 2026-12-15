/**
 * Sidebar entries. Only pages that exist are listed: each admin issue adds its
 * own entry when its page lands, so the menu never links to a missing page.
 */
export type NavItem = { href: string; label: string; icon: "overview" };

export const NAV_ITEMS: readonly NavItem[] = [{ href: "/", label: "Overview", icon: "overview" }];

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
