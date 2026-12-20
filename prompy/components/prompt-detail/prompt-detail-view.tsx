import Link from "next/link";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import { formatPrice } from "@/lib/config";
import type { PromptDetail } from "@/lib/prompt-detail/types";
import { StarButton, StarTally } from "@/components/star-button";
import { TagLinks } from "@/components/tag-links";
import { TrustBadge } from "@/components/trust-badge";
import { TRUST_MEANING } from "@/lib/trust";
import { AuthorLine } from "./author-line";
import { DetailPanels } from "./detail-panels";
import { ModelBadge } from "./model-badge";
import { ReportListing } from "./report-listing";

const STATUS_NOTE: Partial<Record<PromptDetail["status"], string>> = {
  draft: "Draft · only you can see this",
  submitted: "In review · only you can see this",
  changes_requested: "Changes requested · only you can see this",
  rejected: "Not approved · only you can see this",
  archived: "Archived · only you can see this",
};

const testDay = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

function priceLabel(detail: PromptDetail) {
  if (detail.access === "free" || detail.priceMinor === null) return "Free to use";
  return formatPrice(detail.priceMinor, detail.currency ?? undefined);
}

/** The prompt details page. Server rendered; only the panels are interactive. */
export function PromptDetailView({ detail }: { detail: PromptDetail }) {
  // Tag pages list only published public prompts, so only those link to them.
  const listed = detail.status === "published" && detail.visibility === "public";
  const ownerNote = detail.viewer.isOwner
    ? (STATUS_NOTE[detail.status] ?? (detail.visibility === "private" ? "Private · only you can see this" : null))
    : null;
  const accessNote = detail.viewer.isOwner
    ? "You own this prompt"
    : detail.viewer.entitled
      ? "Purchased"
      : null;

  return (
    <main className="site-shell detail-page">
      <div className="breadcrumb">
        <Link href="/explore">
          <ArrowLeft size={15} /> Explore
        </Link>
        <span>/</span>
        {detail.hub ? <Link href={`/hubs/${detail.hub.slug}`}>{detail.hub.name}</Link> : <span>Prompt</span>}
        <span>/</span>
        <span>{detail.title}</span>
      </div>

      <div className="detail-heading">
        <div>
          <span className="eyebrow">
            {detail.type.toUpperCase()}
            {detail.hub && ` / ${detail.hub.name.toUpperCase()}`}
            {detail.isSample && " / SAMPLE LISTING"}
          </span>
          <h1>
            {detail.title}
            <em>.</em>
          </h1>
          {detail.summary && <p>{detail.summary}</p>}
        </div>
        <div className="detail-top-actions">
          {/* Only publicly listed prompts can be starred; an owner's draft or
              private prompt shows its count read-only. */}
          {detail.viewer.canStar ? (
            <StarButton
              key={`${detail.viewer.starred}:${detail.starCount}`}
              promptId={detail.id}
              title={detail.title}
              initialStarred={detail.viewer.starred}
              initialCount={detail.starCount}
            />
          ) : (
            <StarTally count={detail.starCount} />
          )}
          <span className={detail.access === "free" ? "access-tag free" : "access-tag paid"}>
            {detail.access === "paid" && <LockKeyhole size={12} aria-hidden="true" />}
            {priceLabel(detail)}
          </span>
        </div>
      </div>

      <div className="detail-meta">
        <AuthorLine author={detail.author} />
        <span className="detail-meta-right">
          {detail.trust && <TrustBadge level={detail.trust.level} />}
          <ModelBadge model={detail.bestModel} />
          {ownerNote && <span className="owner-note">{ownerNote}</span>}
          {accessNote && <span className="owner-note">{accessNote}</span>}
        </span>
      </div>

      <DetailPanels detail={detail} />

      <div className="detail-lower">
        <section>
          <span className="eyebrow">ABOUT THIS RESOURCE</span>
          <h2>What to know before using it</h2>
          <dl className="fact-list">
            {(
              [
                ["Intended use", detail.about.intendedUse],
                ["Requirements", detail.about.requirements],
                ["How to use", detail.about.usageInstructions],
                ["Limitations", detail.about.limitations],
                ["Source / attribution", detail.about.attribution],
              ] as const
            )
              .filter(([, value]) => value && value.trim())
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
        </section>
        <aside className="detail-aside">
          <h3>At a glance</h3>
          {detail.bestModel && (
            <div>
              <span>Works best with</span>
              <b>{detail.bestModel}</b>
            </div>
          )}
          {detail.versions.length > 1 && (
            <div>
              <span>Model versions</span>
              <b>{detail.versions.map((version) => version.modelName ?? "Any model").join(", ")}</b>
            </div>
          )}
          {detail.aiTools.length > 0 && (
            <div>
              <span>Works with</span>
              <TagLinks tags={detail.aiTools} label="Works with" linked={listed} />
            </div>
          )}
          {detail.trust && (
            <div>
              <span>Label</span>
              <b>{TRUST_MEANING[detail.trust.level]}</b>
              {detail.trust.tests.map((test) => (
                <b key={test.model}>
                  {test.model}, {testDay.format(new Date(test.testedOn))}
                </b>
              ))}
            </div>
          )}
          <div>
            <span>Language</span>
            <b>{detail.language}</b>
          </div>
          <div>
            <span>Access</span>
            <b>{detail.access === "free" ? "Free" : `Paid · ${priceLabel(detail)}`}</b>
          </div>
          {detail.tags.length > 0 && (
            <div>
              <span>Tags</span>
              <TagLinks tags={detail.tags} label="Tags" hash linked={listed} />
            </div>
          )}
          <div>
            <span>Version</span>
            <b>{detail.revision}</b>
          </div>
          {!detail.locked && detail.isSample && detail.access === "free" && (
            <Link href={`/practice/${detail.slug}`} className="button button-dark">
              Fill placeholders <ArrowRight size={16} />
            </Link>
          )}
          {detail.viewer.canReport && (
            <ReportListing
              key={`${detail.id}:${detail.revisionId}:${detail.viewer.hasOpenReport}`}
              promptId={detail.id}
              revisionId={detail.revisionId}
              initialReported={detail.viewer.hasOpenReport}
            />
          )}
        </aside>
      </div>
    </main>
  );
}
