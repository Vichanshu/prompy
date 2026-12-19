"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardCheck, FileText, History, LayoutDashboard, Layers, Flag, ListChecks, ScanSearch, ShieldAlert, ShoppingCart, Tag, UserSearch, UsersRound } from "lucide-react";
import { isActive, type NavItem } from "@/lib/nav";

const ICONS = { overview: LayoutDashboard, staff: UsersRound, review: ClipboardCheck, audit: History, users: UserSearch, prompts: FileText, hubs: Layers, tags: Tag, search: ScanSearch, jobs: ListChecks, reports: Flag, orders: ShoppingCart, security: ShieldAlert } as const;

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
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
