import { BookOpen, LockKeyhole, Send } from "lucide-react";
import type { LibraryItem, LibraryScope } from "@/lib/library/types";
import { RowActions } from "./row-actions";

const updated = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const ICON = { private: LockKeyhole, ready: Send, published: BookOpen } as const;

/** One prompt in the library: metadata only, plus its owner-only actions. */
export function LibraryRow({ item, scope }: { item: LibraryItem; scope: LibraryScope }) {
  const Icon = ICON[scope];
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
        <small>Edited {updated(item.updatedAt)}</small>
      </div>
      <RowActions item={item} scope={scope} />
    </li>
  );
}
