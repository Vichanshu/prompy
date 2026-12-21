"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy } from "lucide-react";
import { detectPlaceholders, fillPlaceholders } from "@/lib/drafts/text";

/** One readable version of the prompt (the recommended one comes first). */
export type PracticeVersion = { key: string; modelName: string | null; text: string };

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
  const [copied, setCopied] = useState(false);
  const assembled = fillPlaceholders(version.text, values);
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
                onChange={(event) => {
                  setVersionKey(event.target.value);
                  setCopied(false);
                }}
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
                  onChange={(event) => {
                    setCopied(false);
                    setValues((current) => ({
                      ...current,
                      [name]: event.target.value,
                    }));
                  }}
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
              try {
                await navigator.clipboard.writeText(assembled);
                setCopied(true);
              } catch {
                setCopied(false);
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
