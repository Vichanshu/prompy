"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export type SecondaryDialogAction = {
  label: string;
  onClick: () => void;
  tone?: "outline" | "danger";
};

/**
 * Designer modal confirmation built on the native <dialog>: the browser traps
 * focus, makes the page behind it inert, closes on Escape and returns focus to
 * the button that opened it. Cancel is focused first so Enter never confirms
 * by accident.
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  cancelLabel = "Cancel",
  pendingLabel = "Working…",
  pending = false,
  error = "",
  tone = "danger",
  secondaryAction,
  onConfirm,
  onCancel,
  onClosed,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  cancelLabel?: string;
  pendingLabel?: string;
  pending?: boolean;
  error?: string;
  tone?: "danger" | "primary";
  secondaryAction?: SecondaryDialogAction;
  onConfirm: () => void;
  onCancel: () => void;
  /** Called once the dialog has actually closed, so focus can be moved safely. */
  onClosed?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const confirmClass = tone === "primary" ? "button button-dark" : "button button-danger";
  const secondaryClass =
    secondaryAction?.tone === "danger"
      ? "button button-danger-outline"
      : "button button-outline";

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby={titleId}
      onClose={() => onClosed?.()}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      onClick={(event) => {
        if (event.target === ref.current && !pending) onCancel();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="confirm-dialog-actions">
        <button
          type="button"
          className="button button-outline"
          onClick={onCancel}
          disabled={pending}
          autoFocus
        >
          {cancelLabel}
        </button>
        {secondaryAction && (
          <button
            type="button"
            className={secondaryClass}
            onClick={secondaryAction.onClick}
            disabled={pending}
          >
            {secondaryAction.label}
          </button>
        )}
        <button
          type="button"
          className={confirmClass}
          onClick={onConfirm}
          disabled={pending}
        >
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
