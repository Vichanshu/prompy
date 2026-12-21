"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy } from "lucide-react";
import { track } from "@/lib/analytics/client";
import type { CopyTarget } from "@/lib/prompt-detail/copy-target";
import { detectPlaceholders, fillPlaceholders } from "@/lib/drafts/text";

/** One readable version of the prompt (the recommended one comes first). */
export type PracticeVersion = { key: string; modelName: string | null; text: string; target: CopyTarget };

export function PracticePage({
  slug,
  title,
  versions,
}: {
  slug: string;
  title: string;
  versions: PracticeVersion[];
}) {
  const [versionKey, setVersionKey] = useState(versions[0]!.key);
  const version = versions.find((item) => item.key === versionKey) ?? versions[0]!;
  const variables = useMemo(() => detectPlaceholders(version.text), [version.text]);
  const [values, setValues] = useState<Record<string, string>>({});
  // The exact text last written to the clipboard: "Copied" shows only while the preview still matches it.
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const assembled = fillPlaceholders(version.text, values);
  const copied = copiedText === assembled;
  return (
    <main className="site-shell standard-page practice-page">
      <Link href={`/prompt/${slug}`} className="back-link">
        <ArrowLeft size={16} /> Back to prompt
      </Link>
      <div className="page-heading compact">
        <span className="eyebrow">PROMPT PRACTICE / NO AI GENERATION</span>
        <h1>
          Make it your own<em>.</em>
        </h1>
        <p>
          Fill the placeholders for “{title}”, then copy your completed
          prompt. Nothing is sent to an AI service.
        </p>
      </div>
      <div className="practice-grid">
        <section className="form-card">
          <h2>Your details</h2>
          {versions.length > 1 && (
            <label>
              Model version
              <select
                value={version.key}
                onChange={(event) => setVersionKey(event.target.value)}
              >
                {versions.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.modelName ?? "Any model"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {variables.length ? (
            variables.map((name) => (
              <label key={name}>
                {name.replaceAll("_", " ")}
                <textarea
                  value={values[name] ?? ""}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [name]: event.target.value,
                    }))
                  }
                  placeholder={`Enter ${name.replaceAll("_", " ")}`}
                  rows={name === "notes" || name === "diff" ? 5 : 2}
                />
              </label>
            ))
          ) : (
            <p>This prompt has no placeholders. You can copy it as written.</p>
          )}
        </section>
        <section className="form-card">
          <h2>Ready to copy</h2>
          <pre className="prompt-text">{assembled}</pre>
          <button
            type="button"
            className="button button-dark"
            onClick={async () => {
              const text = assembled;
              try {
                await navigator.clipboard.writeText(text);
                setCopiedText(text);
                // A second click while it still says "Copied" is the same copy. Only the target is sent, never what was typed.
                if (copied || !version.target) return;
                if (version.target === "library") track("library_action", { action: "copied" });
                else track("prompt_copied", version.target);
              } catch {
                setCopiedText(null);
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy completed prompt"}
          </button>
        </section>
      </div>
    </main>
  );
}
