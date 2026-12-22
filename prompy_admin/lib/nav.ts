import { can, type Permission } from "./auth/permissions";
import type { StaffRole } from "./auth/roles";

/**
 * Sidebar entries. Only pages that exist are listed: each admin issue adds its
 * own entry when its page lands, so the menu never links to a missing page.
 * `permission` hides an entry from roles that lack it; the page itself checks
 * again, and the server is the only real gate.
 */
export type NavItem = { href: string; label: string; icon: "overview" | "analytics" | "staff" | "review" | "audit" | "users" | "prompts" | "hubs" | "tags" | "search" | "jobs" | "reports" | "orders" | "security" | "settings"; permission: Permission };

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Overview", icon: "overview", permission: "overview.view" },
  { href: "/analytics", label: "Analytics", icon: "analytics", permission: "analytics.view" },
  { href: "/review", label: "Review", icon: "review", permission: "review.decide" },
  { href: "/curation", label: "Curation", icon: "review", permission: "curation.review" },
  { href: "/reports", label: "Reports", icon: "reports", permission: "report.resolve" },
  { href: "/prompts", label: "Prompts", icon: "prompts", permission: "prompt.view" },
  { href: "/users", label: "Users", icon: "users", permission: "user.view" },
  { href: "/orders", label: "Orders", icon: "orders", permission: "commerce.view" },
  { href: "/withdrawals", label: "Withdrawals", icon: "orders", permission: "wallet.view" },
  { href: "/hubs", label: "Hubs", icon: "hubs", permission: "taxonomy.manage" },
  { href: "/tags", label: "Tags", icon: "tags", permission: "taxonomy.manage" },
  { href: "/search", label: "Search index", icon: "search", permission: "search.operate" },
  { href: "/jobs", label: "Cron and jobs", icon: "jobs", permission: "jobs.view" },
  { href: "/security", label: "Security", icon: "security", permission: "security.view" },
  { href: "/settings", label: "Settings", icon: "settings", permission: "settings.view" },
  { href: "/audit", label: "Audit log", icon: "audit", permission: "audit.own" },
  { href: "/staff", label: "Staff", icon: "staff", permission: "staff.view" },
];

export const navFor = (role: StaffRole): NavItem[] => NAV_ITEMS.filter((item) => can(role, item.permission));

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
