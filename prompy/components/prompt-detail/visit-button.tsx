import { ArrowUpRight } from "lucide-react";

/** "Visit output". Render only when the example has an https link. */
export function VisitButton({ href, className = "" }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      referrerPolicy="no-referrer"
      className={`button button-dark visit-button ${className}`.trim()}
    >
      Visit output <ArrowUpRight size={15} aria-hidden="true" />
    </a>
  );
}
