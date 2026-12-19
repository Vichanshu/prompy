"use client";

import { useFormStatus } from "react-dom";

/**
 * A submit button that shows it was pressed. While its form is being sent it is disabled (so a double
 * click cannot send the same form twice) and shows a spinner and `pendingText`. It must sit inside the
 * `<form>`. When a form has several buttons with a name and value, only the one that was pressed
 * changes. `disabled` is for rules the page already knows (for example a missing fresh code).
 */
export function SubmitButton({
  children,
  pendingText = "Working…",
  className = "button",
  name,
  value,
  disabled = false,
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const pressed = pending && (name === undefined || data?.get(name) === value);
  return (
    <button type="submit" name={name} value={value} className={className} disabled={disabled || pending} aria-disabled={disabled || pending} aria-busy={pressed}>
      {pressed ? (
        <>
          <span className="spinner" aria-hidden="true" />
          <span role="status">{pendingText}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
