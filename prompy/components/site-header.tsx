"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Compass, Menu, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDemo } from "@/components/providers/demo-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { signInHref } from "@/lib/auth/redirect";

const links = [
  ["Explore", "/explore"],
  ["Hubs", "/hubs"],
  ["Tags", "/tags"],
  ["Collections", "/collections"],
  ["Creators", "/creators"],
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { ready, user, signOut } = useDemo();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === "Escape"
          : !menuRef.current?.contains(event.target as Node)
      )
        setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);
  const initial = (user?.name || user?.email || "?").trim().charAt(0).toUpperCase();
  return (
    <header className="site-header">
      <div className="site-shell header-inner">
        <Link
          href="/"
          className="brand"
          onClick={() => setOpen(false)}
          aria-label="Prompy home"
        >
          <span className="brand-mark">
            <Compass size={21} strokeWidth={1.6} />
          </span>
          <span>
            prompy<span className="brand-period">.</span>
          </span>
        </Link>
        <nav
          className={open ? "main-nav is-open" : "main-nav"}
          aria-label="Main navigation"
        >
          {links.map(([label, href]) => (
            <Link key={href} href={href} onClick={() => setOpen(false)}>
              {label}
            </Link>
          ))}
          <Link
            href="/dashboard"
            onClick={() => setOpen(false)}
            className="nav-mobile-only"
          >
            Dashboard
          </Link>
        </nav>
        <div className="header-actions">
          <ThemeToggle />
          <Link
            href="/explore"
            className="header-icon"
            aria-label="Search prompts"
          >
            <Search size={19} />
          </Link>
          {!ready ? (
            <span className="header-library" aria-hidden="true">
              &nbsp;
            </span>
          ) : user ? (
            <div className="account-menu" ref={menuRef}>
              <button
                type="button"
                className="account-trigger"
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <span className="account-avatar" aria-hidden="true">
                  {initial}
                </span>
                Account
              </button>
              {menu && (
                <div className="account-panel" role="menu">
                  <div className="account-who">
                    <strong>{user.name}</strong>
                    {user.email}
                  </div>
                  <Link href="/me" role="menuitem" onClick={() => setMenu(false)}>
                    Your profile
                  </Link>
                  <Link href="/dashboard" role="menuitem" onClick={() => setMenu(false)}>
                    Dashboard
                  </Link>
                  <Link href="/wallet" role="menuitem" onClick={() => setMenu(false)}>
                    Wallet
                  </Link>
                  <Link href="/dashboard/starred" role="menuitem" onClick={() => setMenu(false)}>
                    Starred prompts
                  </Link>
                  <Link href="/settings" role="menuitem" onClick={() => setMenu(false)}>
                    Account settings
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setMenu(false);
                      await signOut();
                      router.replace("/");
                      router.refresh();
                    }}
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link href={signInHref("/dashboard")} className="header-library">
              Sign in
            </Link>
          )}
          <Link href="/create" className="button button-dark header-create">
            Share a prompt <ArrowUpRight size={16} />
          </Link>
          <button
            type="button"
            className="header-icon menu-toggle"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={23} /> : <Menu size={23} />}
          </button>
        </div>
      </div>
    </header>
  );
}
