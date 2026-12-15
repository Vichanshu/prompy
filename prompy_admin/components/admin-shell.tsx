import type { ReactNode } from "react";
import { NavLinks } from "./nav-links";

/** Frame for every admin page: skip link, sidebar, landmarks. */
export function AdminShell({ children }: { children: ReactNode }) {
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
        <NavLinks />
      </aside>
      <main id="main" className="admin-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
