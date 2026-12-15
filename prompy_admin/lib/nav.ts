import { atLeast, type StaffRole } from "./auth/roles";

/**
 * Sidebar entries. Only pages that exist are listed: each admin issue adds its
 * own entry when its page lands, so the menu never links to a missing page.
 * `min` hides an entry from lower roles; the page itself checks the role again.
 */
export type NavItem = { href: string; label: string; icon: "overview" | "staff"; min?: StaffRole };

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/staff", label: "Staff", icon: "staff", min: "superadmin" },
];

export const navFor = (role: StaffRole): NavItem[] =>
  NAV_ITEMS.filter((item) => !item.min || atLeast(role, item.min));

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
