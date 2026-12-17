"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Flag } from "lucide-react";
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

/** Report link and form backed by POST /api/me/reports. */
export function ReportListing({ promptId, revisionId, initialReported }: ReportListingProps) {
  const [open, setOpen] = useState(false);
  const [reported, setReported] = useState(initialReported);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [reason, setReason] = useState<ReportReason>("misleading");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const reasonId = useId();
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
    <>
      <button
        type="button"
        className="report-link"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          setError(null);
        }}
      >
        <Flag size={15} aria-hidden="true" /> Report this listing
      </button>

      {open && (
        <form className="report-form" onSubmit={send} noValidate>
          <h3>Report this listing</h3>
          <p>Tell moderators what is wrong. Your identity is never shown to the creator.</p>

          <label htmlFor={reasonId}>
            Reason
            <select
              id={reasonId}
              value={reason}
              aria-describedby={hintId}
              disabled={submitting}
              onChange={(event) => {
                setReason(event.target.value as ReportReason);
                setError(null);
              }}
            >
              {REPORT_REASONS.map((value) => (
                <option key={value} value={value}>
                  {REPORT_REASON_META[value].label}
                </option>
              ))}
            </select>
          </label>
          <p id={hintId} className="report-hint">
            {REPORT_REASON_META[reason].hint}
          </p>

          <label htmlFor={detailsId}>
            Details (required)
            <textarea
              id={detailsId}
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

          <div>
            <button type="submit" className="button button-dark" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit report"}
            </button>
            <button
              type="button"
              className="button button-outline"
              disabled={submitting}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </>
  );
}
