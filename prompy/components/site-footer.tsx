import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-shell footer-grid">
        <div>
          <Link href="/" className="footer-brand">
            prompy<span>.</span>
          </Link>
          <p>Useful prompts for real work, study, and life.</p>
          <small>Frontend prototype · sample catalog</small>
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
          <Link href="/moderation">Review studio preview</Link>
        </div>
        <div className="footer-last">
          <span>Find a better starting point.</span>
          <Link href="/explore" className="button button-outline">
            Start exploring <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
      <div className="site-shell footer-bottom">
        <span>© Prompy · prototype</span>
        <span>Made for useful ideas, shared well.</span>
      </div>
    </footer>
  );
}
