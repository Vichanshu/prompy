import type { ReactNode } from "react";

import type { NavItem } from "@/lib/nav";
import { NavLinks } from "./nav-links";

/** Frame for every signed-in page: skip link, sidebar, who is signed in, landmarks. */
export function AdminShell({
  children,
  items,
  person,
  signOut,
}: {
  children: ReactNode;
  items: NavItem[];
  person: { name: string; roleLabel: string };
  signOut: () => Promise<void>;
}) {
  return (
    <div className="admin-shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="admin-sidebar">
        <p className="admin-brand">
          <span className="eyebrow">PROMPY</span>
          <strong>Admin</strong>
        </p>
        <NavLinks items={items} />
        <div className="admin-person">
          <p>
            <strong>{person.name}</strong>
            <span>{person.roleLabel}</span>
          </p>
          <form action={signOut}>
            <button type="submit" className="admin-signout">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <main id="main" className="admin-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
