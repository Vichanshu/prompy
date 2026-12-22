"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { ChartColumn, ClipboardCheck, FileText, History, LayoutDashboard, Layers, Flag, ListChecks, ScanSearch, ShieldAlert, ShoppingCart, SlidersHorizontal, Tag, UserSearch, UsersRound } from "lucide-react";
import { isActive, type NavItem } from "@/lib/nav";

const ICONS = { overview: LayoutDashboard, analytics: ChartColumn, staff: UsersRound, review: ClipboardCheck, audit: History, users: UserSearch, prompts: FileText, hubs: Layers, tags: Tag, search: ScanSearch, jobs: ListChecks, reports: Flag, orders: ShoppingCart, security: ShieldAlert, settings: SlidersHorizontal } as const;

/** Shows a small spinner beside a sidebar link while its page is loading, so a click is seen to work. */
function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="spinner nav-spinner" role="status" aria-label="Loading" /> : null;
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="admin-nav">
      <ul>
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const active = isActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link href={item.href} aria-current={active ? "page" : undefined} className="admin-nav-link">
                <Icon size={16} aria-hidden="true" />
                {item.label}
                <LinkPending />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
