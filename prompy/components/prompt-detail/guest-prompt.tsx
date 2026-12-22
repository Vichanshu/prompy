import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { blurFiller, type GuestPreview } from "@/lib/prompt-detail/guest-preview";

/**
 * A free prompt as a visitor without an account sees it: the same box and type
 * as the signed-in page, the opening text as written, then the rest blurred
 * with a sign-in button over it.
 *
 * The text after the cut is not here at all: the server never sent it, so the
 * blur hides nothing that could be uncovered. What is blurred is made-up filler.
 */
export function GuestPrompt({ slug, preview }: { slug: string; preview: GuestPreview }) {
  const next = encodeURIComponent(`/prompt/${slug}`);
  return (
    <>
      <p className="panel-helper">
        Replace anything in <code>{"{braces}"}</code> with your own information.
      </p>
      <div className="guest-box">
        <pre className="prompt-text guest-text">
          {preview.shown}
          {preview.shown ? " " : ""}
          <span className="guest-blur" aria-hidden="true" data-nosnippet>
            {blurFiller(preview.hiddenChars)}
          </span>
        </pre>
        <div className="guest-cta">
          <LockKeyhole size={18} aria-hidden="true" />
          <strong>Sign in to view the full prompt</strong>
          <div className="guest-actions">
            <Link href={`/auth?next=${next}`} className="button button-dark">
              Sign in to view full prompt
            </Link>
            <Link href={`/auth/register?next=${next}`} className="button button-outline">
              Sign up free
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

/** Stands where the Copy button is on the signed-in page. */
export function GuestCopyLink({ slug }: { slug: string }) {
  return (
    <Link href={`/auth?next=${encodeURIComponent(`/prompt/${slug}`)}`} className="button button-outline copy-button">
      <LockKeyhole size={16} aria-hidden="true" /> Sign in to copy
    </Link>
  );
}
