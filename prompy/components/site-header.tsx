"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useDemo } from "@/components/providers/demo-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";
import { AccountIdentity } from "@/components/profile/account-identity";
import { signInHref } from "@/lib/auth/redirect";

const links = [
  ["Explore", "/explore"],
  ["Trending", "/trending"],
  ["Hubs", "/hubs"],
  ["Tags", "/tags"],
  ["Collections", "/collections"],
  ["Creators", "/creators"],
];

function isCurrentPath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const { ready, user, profile, signOut } = useDemo();
  const [menu, setMenu] = useState(false);
  // The drawer menu is only used once its toggle works (never without JavaScript).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const headerRef = useRef<HTMLElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const navId = useId();
  const accountMenuId = useId();

  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          setMenu(false);
          accountTriggerRef.current?.focus();
        }
      } else if (!menuRef.current?.contains(event.target as Node)) {
        setMenu(false);
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [menu]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuToggleRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  const onAccountKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!menu && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setMenu(true);
      requestAnimationFrame(() => {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
        );
        if (!items.length) return;
        const target = event.key === "ArrowDown" ? items[0] : items[items.length - 1];
        target?.focus();
      });
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = (index + 1) % items.length;
    else if (event.key === "ArrowUp") next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    if (next >= 0) {
      event.preventDefault();
      items[next]?.focus();
    }
  };

  const accountLabel = profile ? `@${profile.handle}` : user?.name.trim() || "Account";

  return (
    <header className="site-header" ref={headerRef} data-mounted={mounted ? "" : undefined}>
      <div className="site-shell header-inner">
        <Link
          href="/"
          className="brand"
          onClick={() => setOpen(false)}
          aria-label="Prompy home"
        >
          <BrandMark />
          <span>
            prompy<span className="brand-period">.</span>
          </span>
        </Link>
        <nav
          id={navId}
          className={open ? "main-nav is-open" : "main-nav"}
          aria-label="Main navigation"
        >
          {links.map(([label, href]) => (
            <Link
              key={href}
              href={href}
              aria-current={isCurrentPath(pathname, href) ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              {label}
            </Link>
          ))}
          <Link
            href="/dashboard"
            aria-current={isCurrentPath(pathname, "/dashboard") ? "page" : undefined}
            onClick={() => setOpen(false)}
            className="nav-mobile-only"
          >
            Dashboard
          </Link>
          <Link
            href="/create"
            aria-current={isCurrentPath(pathname, "/create") ? "page" : undefined}
            onClick={() => setOpen(false)}
            className="nav-compact-only"
          >
            Share a prompt
          </Link>
          {ready && !user && (
            <Link
              href={signInHref("/dashboard")}
              onClick={() => setOpen(false)}
              className="nav-mobile-only"
            >
              Sign in
            </Link>
          )}
        </nav>
        <div className="header-actions">
          <ThemeToggle />
          <Link
            href="/explore"
            className="header-icon header-search"
            aria-label="Search prompts"
          >
            <Search size={19} aria-hidden="true" />
          </Link>
          {!ready ? (
            <span className="header-library" aria-hidden="true">
              &nbsp;
            </span>
          ) : user ? (
            <div className="account-menu" ref={menuRef} onKeyDown={onAccountKeyDown}>
              <button
                ref={accountTriggerRef}
                type="button"
                className="account-trigger"
                aria-haspopup="menu"
                aria-expanded={menu}
                aria-controls={accountMenuId}
                aria-label={`Account menu for ${accountLabel}`}
                title={accountLabel}
                onClick={() => setMenu(!menu)}
              >
                <AccountIdentity key={profile?.avatar.src} avatar={profile?.avatar} label={accountLabel} name={profile?.displayName || user.name} />
              </button>
              {menu && (
                <div id={accountMenuId} className="account-panel" role="menu">
                  <div className="account-who">
                    <strong>{profile?.displayName || user.name}</strong>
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
            Share a prompt <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <button
            ref={menuToggleRef}
            type="button"
            className="header-icon menu-toggle"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls={navId}
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={23} aria-hidden="true" /> : <Menu size={23} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}
