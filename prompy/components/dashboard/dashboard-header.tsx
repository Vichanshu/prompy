import Link from "next/link";
import { Eye, Pencil, Plus } from "lucide-react";
import { AvatarThumb } from "@/components/profile/avatar-card";
import { creatorHref } from "@/lib/profiles/links";
import type { DashboardFrame } from "@/lib/server/dashboard";

/** Who is signed in, plus the owner's main actions. */
export function DashboardHeader({ frame }: { frame: DashboardFrame }) {
  return (
    <header className="dashboard-header">
      <div className="dashboard-who">
        <AvatarThumb avatar={frame.avatar} size={64} />
        <div>
          <span className="eyebrow">YOUR DASHBOARD · ONLY YOU CAN SEE THIS</span>
          <h1>
            {frame.displayName}
            <em>.</em>
          </h1>
          <p className="profile-handle">@{frame.handle}</p>
        </div>
      </div>
      <div className="dashboard-actions">
        <Link href="/create" className="button button-dark">
          <Plus size={16} aria-hidden="true" /> New prompt
        </Link>
        <Link href="/settings" className="button button-outline">
          <Pencil size={15} aria-hidden="true" /> Edit profile
        </Link>
        <Link href={`${creatorHref(frame.handle)}?view=visitor`} className="button button-outline">
          <Eye size={15} aria-hidden="true" /> See your public profile
        </Link>
      </div>
    </header>
  );
}
