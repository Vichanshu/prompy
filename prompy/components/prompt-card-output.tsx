import Link from "next/link";
import { MarkdownView } from "@/components/markdown-view";

/**
 * The art slot of a prompt card for a prompt with a saved text example: the
 * start of the real output on a small sheet of paper, same size as the picture
 * it replaces. Decorative, since the card's title already names the prompt.
 */
export function PromptCardOutput({
  href,
  title,
  type,
  excerpt,
  isSample,
}: {
  href: string;
  title: string;
  type: string;
  excerpt: string;
  isSample: boolean;
}) {
  return (
    <Link href={href} className="prompt-card-art card-output" aria-label={`View ${title}`}>
      <span className="co-sheet" aria-hidden="true">
        <span className="co-head">
          <span>Example output</span>
          <span>{isSample ? "Sample" : `P / ${type.toUpperCase()}`}</span>
        </span>
        <MarkdownView text={excerpt} />
      </span>
    </Link>
  );
}
