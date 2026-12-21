import { EngravedLoader } from "./engraved-loader";
import { LoadingMessage } from "./loading-message";

/** Centered branded SVG loader for focused, non-grid route transitions. */
export function CenteredPageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <main className="site-shell standard-page loading-page">
      <EngravedLoader label={label} />
    </main>
  );
}

/** Shared curved skeleton card matching PromptCard proportions. */
export function SkeletonPromptCard() {
  return (
    <div className="prompt-card skeleton-card" aria-hidden="true">
      <div className="skeleton-art skeleton-block" />
      <div className="prompt-card-body skeleton-card-body">
        <div className="skeleton-row-split">
          <span className="skeleton-block skeleton-pill" />
          <span className="skeleton-block skeleton-pill short" />
        </div>
        <span className="skeleton-block skeleton-title" />
        <span className="skeleton-block skeleton-line" />
        <span className="skeleton-block skeleton-line medium" />
        <div className="skeleton-card-foot">
          <span className="skeleton-block skeleton-avatar" />
          <span className="skeleton-block skeleton-line short" />
        </div>
      </div>
    </div>
  );
}

/** Layout-matching skeleton for /prompt/[slug]. */
export function PromptDetailSkeleton() {
  return (
    <main className="site-shell detail-page" role="status" aria-label="Loading prompt">
      <span className="sr-only">Loading prompt…</span>
      <LoadingMessage />
      <div className="skeleton-stack" aria-hidden="true">
        <span className="skeleton-block skeleton-pill" />
        <span className="skeleton-block skeleton-hero-title" />
        <span className="skeleton-block skeleton-line medium" />
      </div>
      <div className="detail-panels skeleton-detail-panels" aria-hidden="true">
        <div className="read-panel skeleton-panel">
          <span className="skeleton-block skeleton-title" />
          <span className="skeleton-block skeleton-body-box" />
        </div>
        <div className="read-panel example-panel skeleton-panel">
          <span className="skeleton-block skeleton-title" />
          <span className="skeleton-block skeleton-body-box" />
        </div>
      </div>
    </main>
  );
}

/** Layout-matching skeleton for /dashboard and /dashboard/[section]. */
export function DashboardSkeleton() {
  return (
    <main className="site-shell standard-page dashboard-page" role="status" aria-label="Loading dashboard">
      <span className="sr-only">Loading dashboard…</span>
      <LoadingMessage />
      <div className="skeleton-stack" aria-hidden="true">
        <span className="skeleton-block skeleton-pill" />
        <span className="skeleton-block skeleton-hero-title" />
      </div>
      <div className="library-layout skeleton-dashboard-layout" aria-hidden="true">
        <div className="skeleton-nav-col">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="skeleton-block skeleton-nav-item" />
          ))}
        </div>
        <div className="prompt-grid library-grid">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonPromptCard key={i} />
          ))}
        </div>
      </div>
    </main>
  );
}

/** Layout-matching skeleton for creator profiles. */
export function ProfileSkeleton() {
  return (
    <main className="site-shell standard-page profile-page" role="status" aria-label="Loading profile">
      <span className="sr-only">Loading profile…</span>
      <LoadingMessage />
      <div className="profile-hero skeleton-profile-hero" aria-hidden="true">
        <div className="skeleton-stack">
          <span className="skeleton-block skeleton-pill" />
          <span className="skeleton-block skeleton-hero-title" />
          <span className="skeleton-block skeleton-line medium" />
        </div>
        <span className="skeleton-block skeleton-avatar-card" />
      </div>
      <div className="prompt-grid" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <SkeletonPromptCard key={i} />
        ))}
      </div>
    </main>
  );
}

/** Layout-matching skeleton for /hubs, /tags, /collections, and /creators index pages. */
export function DirectoryGridSkeleton({ label = "Loading directory" }: { label?: string }) {
  return (
    <main className="site-shell standard-page" role="status" aria-label={label}>
      <span className="sr-only">{label}…</span>
      <LoadingMessage />
      <div className="skeleton-stack" aria-hidden="true">
        <span className="skeleton-block skeleton-pill" />
        <span className="skeleton-block skeleton-hero-title" />
      </div>
      <div className="prompt-grid skeleton-directory-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <SkeletonPromptCard key={i} />
        ))}
      </div>
    </main>
  );
}
