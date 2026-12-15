import type { ReactNode } from "react";

/** Plain centred card for every page a signed-out person can see. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page" id="main">
      <div className="auth-card">
        <p className="auth-brand">
          <span className="eyebrow">PROMPY</span>
          <strong>Admin</strong>
        </p>
        {children}
      </div>
    </main>
  );
}
