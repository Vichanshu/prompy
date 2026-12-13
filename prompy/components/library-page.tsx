"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Copy,
  LockKeyhole,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import { catalog, getHub } from "@/lib/catalog";
import { useDemo } from "@/components/providers/demo-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { PromptCard } from "@/components/prompt-card";
import { catalogCard } from "@/lib/discovery/catalog-cards";

type Tab = "private" | "starred" | "purchased" | "drafts" | "published";
const tabs: { id: Tab; label: string }[] = [
  { id: "private", label: "Private prompts" },
  { id: "starred", label: "Starred" },
  { id: "purchased", label: "Purchased" },
  { id: "drafts", label: "My drafts" },
  { id: "published", label: "Published" },
];

export function LibraryPage({ initialTab }: { initialTab: Tab }) {
  const { ready, signedIn, stars, prompts, deletePrompt } = useDemo();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [copyMessage, setCopyMessage] = useState("");
  const copyLocalPrompt = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage("Prompt copied.");
    } catch {
      setCopyMessage("Clipboard unavailable. Open Edit to select the text.");
    }
  };
  if (!ready)
    return (
      <main className="site-shell standard-page">
        <p>Loading your library…</p>
      </main>
    );
  if (!signedIn)
    return (
      <main className="site-shell standard-page">
        <EmptyState
          title="Your library is personal"
          description="Sign in with a verified account to open your library. Saved prompts and stars still stay in this browser until library storage is connected."
          href="/auth?next=%2Flibrary"
          action="Sign in"
        />
      </main>
    );
  const privatePrompts = prompts.filter(
    (item) => item.visibility === "private",
  );
  const ownDrafts = prompts.filter(
    (item) => item.visibility === "public" && item.status !== "published",
  );
  const ownPublished = prompts.filter(
    (item) => item.visibility === "public" && item.status === "published",
  );
  // Older stars used catalog ids; the details page now stars by slug.
  const starredPrompts = catalog.filter(
    (item) => stars.includes(item.id) || stars.includes(item.slug),
  );
  const localItems =
    tab === "private"
      ? privatePrompts
      : tab === "drafts"
        ? ownDrafts
        : ownPublished;
  return (
    <main className="site-shell standard-page library-page">
      <div className="page-heading compact">
        <span className="eyebrow">YOUR SPACE / LOCAL DEMO</span>
        <h1>
          Your prompt library<em>.</em>
        </h1>
        <p>
          Keep ideas close, revisit discoveries, and prepare your own prompts
          for review.
        </p>
      </div>
      <div className="library-alert">
        <LockKeyhole size={18} />
        <span>
          Browser-only demo storage. This is not secure private storage or a
          signed-in account. Do not save sensitive content.
        </span>
      </div>
      {copyMessage && <p role="status">{copyMessage}</p>}
      <div className="library-layout">
        <nav className="library-tabs" aria-label="Library sections">
          {tabs.map((item) => (
            <button
              type="button"
              key={item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
            >
              {item.label}
              <span>
                {item.id === "private"
                  ? privatePrompts.length
                  : item.id === "starred"
                    ? starredPrompts.length
                    : item.id === "drafts"
                      ? ownDrafts.length
                      : item.id === "published"
                        ? ownPublished.length
                        : "—"}
              </span>
            </button>
          ))}
          <Link href="/create" className="button button-dark">
            <Plus size={16} /> New prompt
          </Link>
        </nav>
        <section className="library-content">
          <div className="library-content-top">
            <div>
              <span className="eyebrow">
                {tabs.find((item) => item.id === tab)?.label.toUpperCase()}
              </span>
              <h2>
                {tab === "private"
                  ? "Only in your space"
                  : tab === "starred"
                    ? "Ideas worth revisiting"
                    : tab === "purchased"
                      ? "Your unlocked prompts"
                      : tab === "drafts"
                        ? "Work in progress"
                        : "Your public work"}
              </h2>
            </div>
            {tab === "private" && (
              <Link href="/create" className="text-link">
                Create private prompt <ArrowRight size={16} />
              </Link>
            )}
          </div>
          {tab === "starred" ? (
            starredPrompts.length ? (
              <div className="prompt-grid library-grid">
                {starredPrompts.map((item) => (
                  <PromptCard key={item.id} prompt={catalogCard(item)} />
                ))}
              </div>
            ) : (
              <EmptyState
                title="No stars yet"
                description="Star a public prompt to find it again here. Starring a paid prompt does not unlock it."
                href="/explore"
                action="Explore prompts"
              />
            )
          ) : tab === "purchased" ? (
            <EmptyState
              title="No purchased prompts"
              description="Real purchases and access entitlements will appear here after a payment provider and backend verification are connected."
              href="/explore?access=free"
              action="Explore free prompts"
            />
          ) : localItems.length ? (
            <div className="local-list">
              {localItems.map((item) => (
                <article key={item.id} className="local-item">
                  <div className="local-item-icon">
                    {tab === "private" ? (
                      <LockKeyhole size={20} />
                    ) : (
                      <BookOpen size={20} />
                    )}
                  </div>
                  <div>
                    <span className="eyebrow">
                      {getHub(item.hub)?.name ?? "Unsorted"} /{" "}
                      {item.status.replaceAll("_", " ")}
                    </span>
                    <h3>{item.title || "Untitled prompt"}</h3>
                    <p>{item.description || "No description yet."}</p>
                    <small>
                      Edited{" "}
                      {new Date(item.updatedAt).toLocaleDateString("en-IN")}
                    </small>
                  </div>
                  <div className="local-item-actions">
                    {tab === "private" && (
                      <button
                        type="button"
                        className="button button-outline"
                        onClick={() => copyLocalPrompt(item.promptText)}
                      >
                        <Copy size={16} /> Copy
                      </button>
                    )}
                    <Link
                      href={`/create?edit=${encodeURIComponent(item.id)}`}
                      className="button button-outline"
                    >
                      Edit
                    </Link>
                    <button
                      type="button"
                      className="delete-local-button"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Delete this local demo prompt? This cannot be undone.",
                          )
                        )
                          deletePrompt(item.id);
                      }}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState
              title={
                tab === "private"
                  ? "A place for your own prompts"
                  : tab === "drafts"
                    ? "No drafts yet"
                    : "Nothing published in this demo"
              }
              description={
                tab === "private"
                  ? "Create a reusable prompt for your own work. This browser demo is not suitable for sensitive content."
                  : tab === "drafts"
                    ? "Start a public submission, save it as a draft, and return here to edit it."
                    : "The demo review studio can mark a local submission as published. It will not enter the public catalog."
              }
              href="/create"
              action="Create a prompt"
            />
          )}
        </section>
      </div>
    </main>
  );
}
