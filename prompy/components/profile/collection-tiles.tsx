import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { collectionHref } from "@/lib/profiles/links";
import { COLLECTION_KINDS, KIND_LABEL, type CollectionKind } from "@/lib/profiles/tabs";

const BLURB: Record<CollectionKind, string> = {
  prompts: "Single prompts ready to copy and adapt.",
  skills: "Reusable instructions that teach an AI a task.",
  workflows: "Multi-step chains that run start to finish.",
};

/** Prompts, Skills and Workflows tiles, each opening its own collection page. */
export function CollectionTiles({
  handle,
  counts,
  isOwner,
  preview = false,
}: {
  handle: string;
  counts: Record<CollectionKind, number>;
  isOwner: boolean;
  /** Keeps the owner's visitor preview on when a tile is opened. */
  preview?: boolean;
}) {
  return (
    <section className="profile-section" aria-labelledby="collections-heading">
      <div className="section-heading">
        <div>
          <span className="eyebrow">{isOwner ? "PUBLIC, PRIVATE, PURCHASED AND STARRED" : "PUBLISHED WORK"}</span>
          <h2 id="collections-heading">
            Collections<em>.</em>
          </h2>
        </div>
      </div>
      <div className="collection-grid">
        {COLLECTION_KINDS.map((kind) => {
          const label = KIND_LABEL[kind];
          const count = counts[kind];
          return (
            <Link key={kind} href={collectionHref(handle, kind, { preview })} className="collection-card">
              <span className="eyebrow">{count === 1 ? `1 public ${label.one}` : `${count} public ${label.many}`}</span>
              <h2>{label.title}</h2>
              <p>{BLURB[kind]}</p>
              <span className="collection-card-end">
                Open {label.many} <ArrowUpRight size={17} aria-hidden="true" />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
