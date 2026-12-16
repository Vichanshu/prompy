import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { formatPrice } from "@/lib/config";

/**
 * Lines drawn under the blur. They are fixed filler, never the prompt: the
 * server does not send locked text, so there is nothing real to reveal.
 */
const FILLER = [
  "You are an expert assistant. Work through the task in clear steps.",
  "Ask for any missing details before you start: {context}, {goal}.",
  "Structure the answer with headings and a short summary at the end.",
  "Check the result against the requirements and list open questions.",
  "Adapt tone and length to the audience described in the input.",
  "Finish with next steps the reader can act on today.",
];

export function LockedPrompt({
  slug,
  preview,
  priceMinor,
  currency,
}: {
  slug: string;
  preview: string | null;
  priceMinor: number | null;
  currency: string | null;
}) {
  return (
    <div className="locked-panel">
      <div className="locked-ghost" aria-hidden="true">
        {FILLER.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </div>
      <div className="lock-card">
        <LockKeyhole size={26} aria-hidden="true" />
        <h3>Prompt locked</h3>
        {preview && <p>{preview}</p>}
        {priceMinor !== null && (
          <strong>{formatPrice(priceMinor, currency ?? undefined)}</strong>
        )}
        <Link href={`/checkout/${slug}`} className="button button-dark lock-unlock">
          Unlock prompt
        </Link>
        <p className="lock-note">
          Purchases are not open yet. Buyers will unlock the full prompt for every model listed.
        </p>
      </div>
    </div>
  );
}
