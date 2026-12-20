import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { trendingHref } from "@/lib/trending/href";
import { PAGE_SIZE, type Period } from "@/lib/trending/rules";

/** Previous / Next links for the chart. Plain links, so paging works without JavaScript. */
export function ChartPager({ period, hub, page, total }: { period: Period; hub?: string; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  return (
    <nav className="pager" aria-label="Chart pages">
      {page > 1 ? (
        <Link href={trendingHref({ period, hub, page: page - 1 })} className="button button-outline" rel="prev">
          <ArrowLeft size={16} aria-hidden="true" /> Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="trend-page-count">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link href={trendingHref({ period, hub, page: page + 1 })} className="button button-dark" rel="next">
          Next <ArrowRight size={16} aria-hidden="true" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
