import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import type { GuestPreview } from "@/lib/prompt-detail/guest-preview";

/**
 * What a visitor without an account sees of a free prompt: the opening half,
 * then blurred bars, then a card asking them to sign in for the rest.
 *
 * The text after the cut is not here at all: the server never sent it, so the
 * blur hides nothing that could be uncovered. The bars are empty elements, so
 * search engines do not read made-up text on the page either.
 */
export function GuestPrompt({ slug, preview }: { slug: string; preview: GuestPreview }) {
  const next = encodeURIComponent(`/prompt/${slug}`);
  return (
    <div className="guest-prompt">
      <p className="panel-helper">
        You are reading the first half. Sign in to read the whole prompt, copy it and fill in its placeholders.
      </p>
      {preview.shown && <pre className="prompt-text guest-shown">{preview.shown}</pre>}
      <div className="guest-hidden" aria-hidden="true">
        {Array.from({ length: preview.hiddenLines }, (_, index) => (
          <span key={index} className="guest-bar" />
        ))}
      </div>
      <div className="lock-card guest-card">
        <LockKeyhole size={22} aria-hidden="true" />
        <h3>Read the full prompt</h3>
        <p>Free to use. Create an account or sign in to see the rest and copy it.</p>
        <div className="guest-actions">
          <Link href={`/auth/register?next=${next}`} className="button button-dark">
            Sign up free
          </Link>
          <Link href={`/auth?next=${next}`} className="button">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
