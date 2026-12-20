"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Flag, X } from "lucide-react";
import { DesignerSelect, type SelectOption } from "@/components/ui/designer-select";
import {
  REPORT_DETAILS_MAX,
  REPORT_MESSAGES,
  REPORT_REASON_META,
  REPORT_REASONS,
  unicodeLength,
  validateReportInput,
  type ReportReason,
} from "@/lib/reports/validation";

type ReportListingProps = {
  promptId: string;
  revisionId: string;
  initialReported: boolean;
};

const REASON_OPTIONS: SelectOption[] = REPORT_REASONS.map((value) => ({
  value,
  label: REPORT_REASON_META[value].label,
}));

/**
 * Report link and compact anchored popover backed by POST /api/me/reports.
 * Opens next to the trigger without dimming or blocking the page background.
 */
export function ReportListing({ promptId, revisionId, initialReported }: ReportListingProps) {
  const [open, setOpen] = useState(false);
  const [reported, setReported] = useState(initialReported);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [reason, setReason] = useState<ReportReason>("misleading");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mounted = useRef(true);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const popoverId = useId();
  const titleId = useId();
  const reasonLabelId = useId();
  const hintId = useId();
  const detailsId = useId();
  const counterId = useId();
  const errorId = useId();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setReported(initialReported);
  }, [initialReported]);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || submitting) return;
      // Yield to any open DesignerSelect menu inside the popover first.
      if (anchorRef.current?.querySelector(".designer-select.is-open")) return;
      setOpen(false);
      setError(null);
      triggerRef.current?.focus();
    };
    const onPointerDown = (event: MouseEvent) => {
      if (submitting) return;
      if (!anchorRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setError(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, submitting]);

  const closePopover = () => {
    if (submitting) return;
    setOpen(false);
    setError(null);
    triggerRef.current?.focus();
  };

  const trimmedLength = unicodeLength(details.trim());

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || reported) return;

    const checked = validateReportInput({ promptId, revisionId, reason, details });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/me/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checked.data),
      });

      const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (!mounted.current) return;

      if (response.ok) {
        setReported(true);
        setJustSubmitted(true);
        setOpen(false);
        setDetails("");
        return;
      }

      if (response.status === 409) {
        setReported(true);
        setJustSubmitted(false);
        setOpen(false);
        setDetails("");
        return;
      }

      setError(
        typeof payload?.error === "string" && payload.error
          ? payload.error
          : "Could not submit your report. Try again.",
      );
    } catch {
      if (!mounted.current) return;
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  };

  if (reported) {
    return (
      <p role="status" className={justSubmitted ? "success-text report-status" : "report-note"}>
        <Flag size={14} aria-hidden="true" />{" "}
        {justSubmitted ? REPORT_MESSAGES.submitted : REPORT_MESSAGES.alreadyReportedNote}
      </p>
    );
  }

  return (
    <div className="report-anchor" ref={anchorRef}>
      <button
        ref={triggerRef}
        type="button"
        className="report-link"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => {
          setOpen((current) => !current);
          setError(null);
        }}
      >
        <Flag size={15} aria-hidden="true" /> Report this listing
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className="report-popover"
        >
          <div className="report-popover-head">
            <h4 id={titleId}>Report this listing</h4>
            <button
              ref={closeBtnRef}
              type="button"
              className="report-popover-close"
              aria-label="Close report form"
              disabled={submitting}
              onClick={closePopover}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <p className="report-popover-note">
            Tell moderators what is wrong. Your identity is never shown to the creator.
          </p>

          <form className="report-form" onSubmit={send} noValidate>
            <div className="report-field">
              <span id={reasonLabelId} className="report-field-label">
                Reason
              </span>
              <DesignerSelect
                value={reason}
                onChange={(next) => {
                  setReason(next as ReportReason);
                  setError(null);
                }}
                options={REASON_OPTIONS}
                labelledBy={reasonLabelId}
                describedBy={hintId}
                disabled={submitting}
              />
            </div>
            <p id={hintId} className="report-hint">
              {REPORT_REASON_META[reason].hint}
            </p>

            <label htmlFor={detailsId}>
              Details (required)
              <textarea
                id={detailsId}
                rows={3}
                value={details}
                disabled={submitting}
                required
                aria-invalid={error !== null}
                aria-describedby={error ? `${counterId} ${errorId}` : counterId}
                placeholder="Explain what moderators should check (at least 10 characters)..."
                onChange={(event) => {
                  setDetails(event.target.value);
                  if (error) setError(null);
                }}
              />
            </label>
            <p id={counterId} className="report-counter">
              {trimmedLength} / {REPORT_DETAILS_MAX} characters
            </p>

            {error && (
              <p id={errorId} role="alert" className="form-error">
                {error}
              </p>
            )}

            <div className="report-popover-actions">
              <button
                type="button"
                className="button button-outline"
                disabled={submitting}
                onClick={closePopover}
              >
                Cancel
              </button>
              <button type="submit" className="button button-dark" disabled={submitting}>
                {submitting ? "Submitting..." : "Submit report"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
