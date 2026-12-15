"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard } from "lucide-react";
import { isActive, NAV_ITEMS } from "@/lib/nav";

const ICONS = { overview: LayoutDashboard } as const;

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="admin-nav">
      <ul>
        {NAV_ITEMS.map((item) => {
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
