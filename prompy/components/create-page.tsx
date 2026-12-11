"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Eye, Save } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";
import { hubs } from "@/lib/catalog";
import type { Access, LocalPrompt, Visibility } from "@/lib/domain";
import { EmptyState } from "@/components/ui/empty-state";

const blank = {
  title: "",
  description: "",
  promptText: "",
  hub: "students",
  tags: "",
  language: "English",
  models: "ChatGPT",
  access: "free" as Access,
  price: "",
  exampleInput: "",
  exampleOutput: "",
  exampleModel: "",
  usageInstructions: "",
  requirements: "",
  limitations: "",
  attribution: "",
  visibility: "private" as Visibility,
};

export function CreatePage({ editId }: { editId?: string }) {
  const { ready, signedIn, prompts, savePrompt } = useDemo();
  const [form, setForm] = useState(blank);
  const [loadedId, setLoadedId] = useState<string | undefined>();
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  useEffect(() => {
    if (!ready || !editId || loadedId === editId) return;
    const item = prompts.find((prompt) => prompt.id === editId);
    if (!item) return;
    setForm({
      title: item.title,
      description: item.description,
      promptText: item.promptText,
      hub: item.hub,
      tags: item.tags.join(", "),
      language: item.language,
      models: item.models.join(", "),
      access: item.access,
      price: item.priceMinor ? String(item.priceMinor / 100) : "",
      exampleInput: item.exampleInput,
      exampleOutput: item.exampleOutput,
      exampleModel: item.exampleModel,
      usageInstructions: item.usageInstructions,
      requirements: item.requirements,
      limitations: item.limitations,
      attribution: item.attribution,
      visibility: item.visibility,
    });
    setLoadedId(editId);
  }, [ready, editId, loadedId, prompts]);
  const update = (key: keyof typeof blank, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const save = (submit: boolean) => {
    const title = form.title.trim();
    if (!title || !form.promptText.trim()) {
      setError("Add a title and prompt text before saving.");
      return;
    }
    if (submit && (!form.description.trim() || !form.exampleOutput.trim())) {
      setError("A public submission needs a description and example output.");
      return;
    }
    if (
      submit &&
      form.access === "paid" &&
      (!Number.isFinite(Number(form.price)) || Number(form.price) <= 0)
    ) {
      setError("Enter a valid paid price above zero.");
      return;
    }
    const existing = prompts.find((item) => item.id === (editId ?? loadedId));
    const isPublic = form.visibility === "public";
    const item: LocalPrompt = {
      id: existing?.id ?? crypto.randomUUID(),
      title,
      description: form.description.trim(),
      promptText: form.promptText.trim(),
      hub: form.hub,
      tags: form.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 12),
      language: form.language.trim() || "English",
      models: form.models
        .split(",")
        .map((model) => model.trim())
        .filter(Boolean),
      access: isPublic ? form.access : "free",
      priceMinor:
        isPublic && form.access === "paid"
          ? Math.round(Number(form.price) * 100)
          : null,
      exampleInput: form.exampleInput.trim(),
      exampleOutput: form.exampleOutput.trim(),
      exampleModel: form.exampleModel.trim(),
      usageInstructions: form.usageInstructions.trim(),
      requirements: form.requirements.trim(),
      limitations: form.limitations.trim(),
      attribution: form.attribution.trim(),
      visibility: form.visibility,
      status:
        submit && isPublic
          ? "submitted"
          : existing?.status === "submitted"
            ? "draft"
            : (existing?.status ?? "draft"),
      revision: existing ? (existing.revision ?? 0) + 1 : 1,
      updatedAt: new Date().toISOString(),
    };
    if (!savePrompt(item)) {
      setError("Could not save. Enter the demo space and try again.");
      return;
    }
    setError("");
    setLoadedId(item.id);
    window.history.replaceState(
      null,
      "",
      `/create?edit=${encodeURIComponent(item.id)}`,
    );
    setSuccess(
      submit
        ? "Submission saved for the local review demo. It is not publicly visible."
        : "Saved in this browser demo.",
    );
  };
  if (!ready)
    return (
      <main className="site-shell standard-page">
        <p>Loading editor…</p>
      </main>
    );
  if (!signedIn)
    return (
      <main className="site-shell standard-page">
        <EmptyState
          title="Create in your demo space"
          description="Sign in to try the publishing editor. Author attribution and synchronized prompt storage are not connected yet."
          href="/auth?next=%2Fcreate"
          action="Enter demo space"
        />
      </main>
    );
  if (editId && !prompts.some((item) => item.id === editId))
    return (
      <main className="site-shell standard-page">
        <EmptyState
          title="Prompt not found"
          description="This local prompt may have been deleted or saved in another browser."
          href="/library"
          action="Back to library"
        />
      </main>
    );
  return (
    <main className="site-shell standard-page create-page">
      <div className="page-heading compact">
        <span className="eyebrow">PROMPY CREATOR STUDIO / LOCAL DEMO</span>
        <h1>
          {editId ? "Edit your prompt" : "Share what works"}
          <em>.</em>
        </h1>
        <p>
          Keep a prompt private, or prepare a free or paid submission for
          review. Nothing is published to the public catalog yet.
        </p>
      </div>
      <div className="editor-notice">
        Stored only in this browser. Do not enter sensitive or client
        information until authentication and backend privacy rules are
        implemented.
      </div>
      <div className="editor-layout">
        <div className="editor-main">
          <div className="editor-tabs">
            <button
              type="button"
              className={!preview ? "active" : ""}
              onClick={() => setPreview(false)}
            >
              Edit
            </button>
            <button
              type="button"
              className={preview ? "active" : ""}
              onClick={() => setPreview(true)}
            >
              <Eye size={16} /> Preview
            </button>
          </div>
          {preview ? (
            <div className="form-card preview-card">
              <span className="eyebrow">
                {form.visibility === "private"
                  ? "PRIVATE"
                  : `PUBLIC ${form.access.toUpperCase()} SUBMISSION`}
              </span>
              <h2>{form.title || "Untitled prompt"}</h2>
              <p>{form.description || "Add a short description."}</p>
              <div className="preview-panels">
                <div>
                  <h3>Prompt</h3>
                  <pre>{form.promptText || "Add your prompt text."}</pre>
                </div>
                <div>
                  <h3>Example output</h3>
                  <pre>{form.exampleOutput || "Add an example output."}</pre>
                </div>
              </div>
              {form.exampleInput && (
                <p>
                  <b>Sample input:</b> {form.exampleInput}
                </p>
              )}
            </div>
          ) : (
            <form
              className="editor-form"
              onSubmit={(event) => {
                event.preventDefault();
                save(false);
              }}
            >
              <section className="form-card">
                <span className="eyebrow">01 / FOUNDATIONS</span>
                <h2>What does it help with?</h2>
                <label>
                  Title <span>*</span>
                  <input
                    value={form.title}
                    onChange={(event) => update("title", event.target.value)}
                    maxLength={100}
                    placeholder="e.g. Turn lecture notes into a revision map"
                  />
                </label>
                <label>
                  Short description
                  <textarea
                    value={form.description}
                    onChange={(event) =>
                      update("description", event.target.value)
                    }
                    maxLength={300}
                    rows={3}
                    placeholder="Describe the task and expected result."
                  />
                </label>
                <div className="form-row">
                  <label>
                    Hub
                    <select
                      value={form.hub}
                      onChange={(event) => update("hub", event.target.value)}
                    >
                      {hubs.map((hub) => (
                        <option key={hub.slug} value={hub.slug}>
                          {hub.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Language
                    <input
                      value={form.language}
                      onChange={(event) =>
                        update("language", event.target.value)
                      }
                    />
                  </label>
                </div>
                <label>
                  Tags (comma separated)
                  <input
                    value={form.tags}
                    onChange={(event) => update("tags", event.target.value)}
                    placeholder="revision, active recall, study"
                  />
                </label>
              </section>
              <section className="form-card">
                <span className="eyebrow">02 / THE PROMPT</span>
                <h2>Show the actual method</h2>
                <label>
                  Prompt text <span>*</span>
                  <textarea
                    value={form.promptText}
                    onChange={(event) =>
                      update("promptText", event.target.value)
                    }
                    rows={12}
                    maxLength={20000}
                    placeholder="Write the reusable prompt. Mark inputs with {placeholders}."
                  />
                </label>
                <label>
                  Usage instructions
                  <textarea
                    value={form.usageInstructions}
                    onChange={(event) =>
                      update("usageInstructions", event.target.value)
                    }
                    rows={3}
                    placeholder="Explain how someone should adapt and use this prompt."
                  />
                </label>
                <div className="form-row">
                  <label>
                    Requirements
                    <textarea
                      value={form.requirements}
                      onChange={(event) =>
                        update("requirements", event.target.value)
                      }
                      rows={3}
                    />
                  </label>
                  <label>
                    Limitations
                    <textarea
                      value={form.limitations}
                      onChange={(event) =>
                        update("limitations", event.target.value)
                      }
                      rows={3}
                    />
                  </label>
                </div>
              </section>
              <section className="form-card">
                <span className="eyebrow">03 / SAVED EXAMPLE</span>
                <h2>What might it produce?</h2>
                <label>
                  Example output <span>* for public submission</span>
                  <textarea
                    value={form.exampleOutput}
                    onChange={(event) =>
                      update("exampleOutput", event.target.value)
                    }
                    rows={7}
                    placeholder="A saved example showing the shape of the result."
                  />
                </label>
                <label>
                  Sample input or context
                  <textarea
                    value={form.exampleInput}
                    onChange={(event) =>
                      update("exampleInput", event.target.value)
                    }
                    rows={4}
                    placeholder="Synthetic or authorized material used for this example."
                  />
                </label>
                <div className="form-row">
                  <label>
                    AI tool/model used
                    <input
                      value={form.exampleModel}
                      onChange={(event) =>
                        update("exampleModel", event.target.value)
                      }
                      placeholder="Only if you actually used one"
                    />
                  </label>
                  <label>
                    Compatible AI tools
                    <input
                      value={form.models}
                      onChange={(event) => update("models", event.target.value)}
                      placeholder="ChatGPT, Claude"
                    />
                  </label>
                </div>
                <label>
                  Source or attribution
                  <input
                    value={form.attribution}
                    onChange={(event) =>
                      update("attribution", event.target.value)
                    }
                    placeholder="Credit a source when needed"
                  />
                </label>
              </section>
              <section className="form-card">
                <span className="eyebrow">04 / VISIBILITY & ACCESS</span>
                <h2>Who is it for?</h2>
                <div className="choice-grid">
                  <label
                    className={
                      form.visibility === "private"
                        ? "choice-card selected"
                        : "choice-card"
                    }
                  >
                    <input
                      type="radio"
                      name="visibility"
                      checked={form.visibility === "private"}
                      onChange={() => update("visibility", "private")}
                    />
                    <b>Private prompt</b>
                    <span>Only in your local library demo.</span>
                  </label>
                  <label
                    className={
                      form.visibility === "public"
                        ? "choice-card selected"
                        : "choice-card"
                    }
                  >
                    <input
                      type="radio"
                      name="visibility"
                      checked={form.visibility === "public"}
                      onChange={() => update("visibility", "public")}
                    />
                    <b>Public submission</b>
                    <span>Prepare for review; no public posting yet.</span>
                  </label>
                </div>
                {form.visibility === "public" && (
                  <>
                    <label>
                      Access
                      <select
                        value={form.access}
                        onChange={(event) =>
                          update("access", event.target.value)
                        }
                      >
                        <option value="free">Free to use</option>
                        <option value="paid">Paid after purchase</option>
                      </select>
                    </label>
                    {form.access === "paid" && (
                      <label>
                        Demo price in INR
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={form.price}
                          onChange={(event) =>
                            update("price", event.target.value)
                          }
                          placeholder="e.g. 499"
                        />
                      </label>
                    )}
                  </>
                )}
              </section>
              <div className="editor-actions">
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                {success && (
                  <p role="status" className="success-text">
                    <Check size={16} /> {success}
                  </p>
                )}
                <div>
                  <button type="submit" className="button button-outline">
                    <Save size={16} /> Save{" "}
                    {form.visibility === "private" ? "private prompt" : "draft"}
                  </button>
                  {form.visibility === "public" && (
                    <button
                      type="button"
                      className="button button-dark"
                      onClick={() => save(true)}
                    >
                      Submit for review <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>
        <aside className="editor-aside">
          <h3>Publishing path</h3>
          <ol>
            <li>Draft your prompt and example</li>
            <li>Submit for review</li>
            <li>Address requested changes</li>
            <li>Publish after approval</li>
          </ol>
          <p>
            Review status and visibility are separate. A submitted prompt is not
            public. The demo reviewer can change a local status but cannot
            publish to a real audience.
          </p>
          <Link href="/library" className="text-link">
            Back to library <ArrowRight size={16} />
          </Link>
        </aside>
      </div>
    </main>
  );
}
