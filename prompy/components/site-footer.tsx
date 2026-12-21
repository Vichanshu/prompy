import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/ui/brand-mark";
import { BRAND_SLOGAN } from "@/lib/brand";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-shell footer-grid">
        <div>
          <Link href="/" className="footer-brand" aria-label="Prompy home">
            <BrandMark />
            <span>prompy<span className="brand-period">.</span></span>
          </Link>
          <p>{BRAND_SLOGAN}</p>
          <small>Useful prompts for real work, study, and life.</small>
        </div>
        <div>
          <h3>Discover</h3>
          <Link href="/explore">Explore prompts</Link>
          <Link href="/hubs">Browse hubs</Link>
          <Link href="/collections">Collections</Link>
          <Link href="/creators">Creators</Link>
        </div>
        <div>
          <h3>Your space</h3>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/create">Share a prompt</Link>
          <Link href="/settings">Settings</Link>
        </div>
        <div className="footer-last">
          <span>Find a better starting point.</span>
          <Link href="/explore" className="button button-outline">
            Start exploring <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="site-shell footer-bottom">
        <span>
          © Prompy · <Link href="/privacy">Privacy</Link>
        </span>
      </div>
      <div className="footer-designer-banner" aria-hidden="true">
        <div className="footer-banner-wordmark">
          <span className="footer-banner-word">prompy</span><span className="footer-banner-dot">.</span>
        </div>
      </div>
    </footer>
  );
}
