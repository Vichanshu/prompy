import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { TrackView } from "@/components/analytics/track-page";

export default function NotFound() {
  return (
    <main className="site-shell standard-page">
      <TrackView missing />
      <div className="empty-state">
        <span className="eyebrow">404 / ROUTE NOT FOUND</span>
        <h1>That path is missing.</h1>
        <p>Find another route through Prompy&apos;s prompt atlas.</p>
        <Link href="/explore" className="button button-dark">
          Explore prompts <ArrowRight size={16} />
        </Link>
      </div>
    </main>
  );
}
