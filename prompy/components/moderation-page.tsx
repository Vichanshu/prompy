"use client";

import Link from "next/link";
import { ArrowRight, Flag, ShieldAlert } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";
import { EmptyState } from "@/components/ui/empty-state";
import type { PublicationStatus } from "@/lib/domain";

export function ModerationPage() {
  const { ready, signedIn, prompts, reports, setPromptStatus, resolveReport } =
    useDemo();
  if (!ready)
    return (
      <main className="site-shell standard-page">
        <p>Loading review studio…</p>
      </main>
    );
  if (!signedIn)
    return (
      <main className="site-shell standard-page">
        <EmptyState
          title="Review studio preview"
          description="Enter the demo space to view the local review workflow. This is not an administrator account."
          href="/auth?next=%2Fmoderation"
          action="Enter demo space"
        />
      </main>
    );
  const queue = prompts.filter(
    (item) =>
      item.visibility === "public" &&
      [
        "submitted",
        "changes_requested",
        "rejected",
        "published",
        "archived",
      ].includes(item.status),
  );
  const openReports = reports.filter((item) => item.status === "open");
  return (
    <main className="site-shell standard-page moderation-page">
      <div className="page-heading compact">
        <span className="eyebrow">REVIEW STUDIO / INTERFACE PREVIEW</span>
        <h1>
          Keep the catalog useful<em>.</em>
        </h1>
        <p>
          Explore the submission and reporting workflow with local demo data.
        </p>
      </div>
      <div className="moderation-warning">
        <ShieldAlert size={22} />
        <div>
          <strong>Prototype moderation data</strong>
          <p>
            Access is restricted to the admin role. These preview actions still
            change only browser-local records; production moderation requires
            persistent records and an audit trail.
          </p>
        </div>
      </div>
      <div className="moderation-grid">
        <section>
          <div className="section-heading">
            <div>
              <span className="eyebrow">SUBMISSIONS</span>
              <h2>Review queue</h2>
            </div>
            <span>{queue.length} local items</span>
          </div>
          {queue.length ? (
            <div className="review-list">
              {queue.map((item) => (
                <article key={item.id} className="review-item">
                  <div>
                    <span className="eyebrow">
                      {item.status.replaceAll("_", " ")} / {item.access}
                    </span>
                    <h3>{item.title}</h3>
                    <p>{item.description}</p>
                    <small>
                      Prompt and example saved locally. Review before changing
                      status.
                    </small>
                  </div>
                  <div className="review-actions">
                    <Link
                      href={`/create?edit=${encodeURIComponent(item.id)}`}
                      className="button button-outline"
                    >
                      Inspect
                    </Link>
                    <label>
                      Decision
                      <select
                        value={item.status}
                        onChange={(event) =>
                          setPromptStatus(
                            item.id,
                            event.target.value as PublicationStatus,
                          )
                        }
                      >
                        <option value="submitted">Submitted</option>
                        <option value="changes_requested">
                          Changes requested
                        </option>
                        <option value="rejected">Rejected</option>
                        <option value="published">Published locally</option>
                        <option value="archived">Archived</option>
                      </select>
                    </label>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No submissions yet"
              description="A public submission from the creator editor will appear here for the demo workflow."
              href="/create"
              action="Create submission"
            />
          )}
        </section>
        <section>
          <div className="section-heading">
            <div>
              <span className="eyebrow">QUALITY SIGNALS</span>
              <h2>Reports</h2>
            </div>
            <Flag size={20} />
          </div>
          {openReports.length ? (
            <div className="review-list">
              {openReports.map((item) => (
                <article key={item.id} className="review-item">
                  <span className="eyebrow">{item.reason}</span>
                  <h3>{item.promptId}</h3>
                  <p>{item.detail || "No additional detail supplied."}</p>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => resolveReport(item.id)}
                  >
                    Mark resolved locally
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No open reports"
              description="Reports from sample prompt pages are stored in this browser demo. No real moderation service is connected."
            />
          )}
        </section>
      </div>
      <Link href="/library" className="text-link">
        Your library <ArrowRight size={16} />
      </Link>
    </main>
  );
}
