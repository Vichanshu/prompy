import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, PencilLine } from "lucide-react";
import { PromptCard } from "@/components/prompt-card";
import { formatDate } from "@/lib/profiles/dates";
import { collectionHref } from "@/lib/profiles/links";
import { KIND_LABEL, TAB_LABEL, type CollectionKind, type CollectionTab } from "@/lib/profiles/tabs";
import type { CollectionPage, PrivateItem } from "@/lib/server/public-profiles";

const STATUS_LABEL: Record<PrivateItem["status"], string> = {
  draft: "Draft",
  submitted: "In review",
  changes_requested: "Changes requested",
  rejected: "Not approved",
  published: "Published",
  archived: "Archived",
};

/** Tab links for a collection page. Visitors only ever receive the Public tab. */
export function CollectionTabs({
  handle,
  kind,
  tabs,
  active,
}: {
  handle: string;
  kind: CollectionKind;
  tabs: CollectionTab[];
  active: CollectionTab;
}) {
  // Visitors, and the owner's visitor preview, only ever get the Public tab.
  if (tabs.length < 2) return null;
  return (
    <nav className="profile-tabs" aria-label={`${KIND_LABEL[kind].title} tabs`}>
      {tabs.map((tab) => (
        <Link
          key={tab}
          href={collectionHref(handle, kind, { tab })}
          className="profile-tab"
          aria-current={tab === active ? "page" : undefined}
        >
          {TAB_LABEL[tab]}
        </Link>
      ))}
    </nav>
  );
}

function PrivateCard({ item }: { item: PrivateItem }) {
  const updated = formatDate(item.updatedAt);
  return (
    <article className="private-card">
      <span className="eyebrow">
        {item.type.toUpperCase()} · {STATUS_LABEL[item.status]}
      </span>
      <h3>{item.title}</h3>
      {item.summary && <p>{item.summary}</p>}
      <div className="private-card-end">
        <small>Updated {updated}</small>
        {item.editable ? (
          <Link href={`/create?edit=${item.id}`} className="text-link">
            <PencilLine size={15} aria-hidden="true" /> Open in editor
          </Link>
        ) : item.viewable ? (
          <Link href={`/prompt/${item.slug}`} className="text-link">
            <Eye size={15} aria-hidden="true" /> View
          </Link>
        ) : (
          <small>{item.status === "submitted" ? "Locked while in review" : "No editable version"}</small>
        )}
      </div>
    </article>
  );
}

const EMPTY: Record<CollectionTab, (many: string, isOwner: boolean) => string> = {
  public: (many, isOwner) => (isOwner ? `You have no published ${many} yet.` : `No published ${many} yet.`),
  private: (many) => `No private ${many}. Drafts and unpublished ${many} show up here.`,
  purchased: (many) => `No purchased ${many} yet. Paid ${many} you buy will show up here.`,
  starred: (many) => `No starred ${many} yet. Public ${many} you star will show up here.`,
};

export function CollectionList({
  page,
  handle,
  kind,
  tab,
  isOwner,
  preview = false,
}: {
  page: CollectionPage;
  handle: string;
  kind: CollectionKind;
  tab: CollectionTab;
  isOwner: boolean;
  preview?: boolean;
}) {
  if (page.stale) {
    return (
      <p className="profile-empty">
        This page is empty because the list changed.{" "}
        <Link href={collectionHref(handle, kind, { tab, preview })} className="inline-link">
          Back to the first page
        </Link>
      </p>
    );
  }
  if (!page.entries.length) {
    return <p className="profile-empty">{EMPTY[tab](KIND_LABEL[kind].many, isOwner)}</p>;
  }
  return (
    <>
      <div
        className="prompt-grid"
        // Focus lands here when an unstarred card leaves the list.
        {...(tab === "starred" ? { "data-star-list": true, tabIndex: -1 } : {})}
      >
        {page.entries.map((entry) =>
          entry.kind === "card" ? (
            <PromptCard key={entry.card.id} prompt={entry.card} refreshOnStar={tab === "starred"} />
          ) : (
            <PrivateCard key={entry.item.id} item={entry.item} />
          ),
        )}
      </div>
      {(page.prev || page.next) && (
        <nav className="pager" aria-label="Pages">
          {page.prev ? (
            <Link href={collectionHref(handle, kind, { tab, cursor: page.prev, preview })} className="button button-outline" rel="prev">
              <ArrowLeft size={16} aria-hidden="true" /> Previous
            </Link>
          ) : (
            <span />
          )}
          {page.next && (
            <Link href={collectionHref(handle, kind, { tab, cursor: page.next, preview })} className="button button-outline" rel="next">
              Next <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
