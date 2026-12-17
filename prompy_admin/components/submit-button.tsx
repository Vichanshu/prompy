"use client";

import { useFormStatus } from "react-dom";

/**
 * A submit button that is disabled while its form is being sent, so a double click cannot
 * send the same form twice. It must sit inside the `<form>`.
 */
export function SubmitButton({ children, pendingText = "Saving…", className = "button" }: { children: React.ReactNode; pendingText?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-disabled={pending}>
      {pending ? pendingText : children}
    </button>
  );
}
