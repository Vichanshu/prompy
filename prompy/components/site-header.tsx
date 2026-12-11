"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Compass, Menu, Search, X } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";

const links = [
  ["Explore", "/explore"],
  ["Hubs", "/hubs"],
  ["Collections", "/collections"],
  ["Creators", "/creators"],
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { signedIn } = useDemo();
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
            href="/library"
            onClick={() => setOpen(false)}
            className="nav-mobile-only"
          >
            My library
          </Link>
        </nav>
        <div className="header-actions">
          <Link
            href="/explore"
            className="header-icon"
            aria-label="Search prompts"
          >
            <Search size={19} />
          </Link>
          <Link
            href={signedIn ? "/library" : "/auth"}
            className="header-library"
          >
            {signedIn ? "My library" : "Sign in"}
          </Link>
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
