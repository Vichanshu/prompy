import Link from "next/link";
import { Eye, LayoutDashboard } from "lucide-react";
import { creatorHref, previewHref } from "@/lib/profiles/links";

/**
 * Shown only to the profile's owner. Offers a preview of the page as other
 * people see it, and the way back.
 */
export function OwnerBanner({ handle, previewing }: { handle: string; previewing: boolean }) {
  return (
    <aside className="library-alert owner-banner" aria-label="Your profile">
      <Eye size={16} aria-hidden="true" />
      <span>
        {previewing
          ? "You are seeing your profile the way other people do: no edit button, no private, starred or purchased items."
          : "This is your public profile. Visitors see your name, bio, followers, stars and published work, nothing else."}
      </span>
      <span className="owner-banner-links">
        {previewing ? (
          <Link href={creatorHref(handle)} className="inline-link">
            Back to your view
          </Link>
        ) : (
          <Link href={previewHref(handle)} className="inline-link">
            View as visitor
          </Link>
        )}
        <Link href="/dashboard" className="inline-link">
          <LayoutDashboard size={14} aria-hidden="true" /> Dashboard
        </Link>
      </span>
    </aside>
  );
}
