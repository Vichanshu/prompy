import { BookOpen, Clock, LockKeyhole, Send, Star } from "lucide-react";
import { STAGE_LABEL, type LibraryItem, type LibraryStage } from "@/lib/library/types";
import { RowActions } from "./row-actions";

const updated = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const ICON: Record<LibraryStage, typeof BookOpen> = {
  private: LockKeyhole,
  ready: Send,
  in_review: Clock,
  changes_requested: Send,
  not_approved: Send,
  published: BookOpen,
  archived: BookOpen,
};

/** One of the owner's prompts: metadata only (never prompt text), its stage, and owner-only actions. */
export function LibraryRow({ item }: { item: LibraryItem }) {
  const Icon = ICON[item.stage];
  return (
    <li className="local-item library-row">
      <div className="local-item-icon">
        <Icon size={20} aria-hidden="true" />
      </div>
      <div className="library-row-main">
        <span className="eyebrow">
          {item.hub ?? "No hub yet"} / {item.access === "paid" ? "Paid" : "Free"}
        </span>
        <h3>{item.title}</h3>
        <div className="library-row-meta">
          <span className={`stage-badge stage-${item.stage}`}>{STAGE_LABEL[item.stage]}</span>
          {item.stage === "published" && (
            <span className="library-row-stars">
              <Star size={13} aria-hidden="true" /> {item.stars.toLocaleString("en-IN")}
              <span className="sr-only"> {item.stars === 1 ? "star" : "stars"}</span>
            </span>
          )}
          <small>Edited {updated(item.updatedAt)}</small>
        </div>
      </div>
      <RowActions item={item} />
    </li>
  );
}
