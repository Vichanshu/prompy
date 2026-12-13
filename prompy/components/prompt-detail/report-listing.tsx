"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";

type Reason = "inaccurate" | "copied" | "broken" | "other";

/** Report link and form. Reports are still stored in this browser until the moderation backend lands. */
export function ReportListing({ promptId }: { promptId: string }) {
  const { addReport } = useDemo();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [reason, setReason] = useState<Reason>("inaccurate");
  const [detail, setDetail] = useState("");

  const send = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addReport({
      id: crypto.randomUUID(),
      promptId,
      reason,
      detail: detail.trim().slice(0, 1000),
      createdAt: new Date().toISOString(),
      status: "open",
    });
    setSent(true);
    setOpen(false);
    setDetail("");
  };

  return (
    <>
      <button type="button" className="report-link" onClick={() => setOpen(!open)}>
        <Flag size={15} /> Report this listing
      </button>
      {sent && (
        <p role="status" className="success-text">
          Report saved in this browser demo.
        </p>
      )}
      {open && (
        <form className="report-form" onSubmit={send}>
          <h3>Report this listing</h3>
          <p>This demo stores reports in this browser. No moderator is notified yet.</p>
          <label>
            Reason
            <select value={reason} onChange={(event) => setReason(event.target.value as Reason)}>
              <option value="inaccurate">Inaccurate or misleading</option>
              <option value="copied">Copied content</option>
              <option value="broken">Broken prompt or example</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Details
            <textarea
              value={detail}
              onChange={(event) => setDetail(event.target.value)}
              maxLength={1000}
              placeholder="What should a moderator check?"
            />
          </label>
          <div>
            <button type="submit" className="button button-dark">
              Save report
            </button>
            <button type="button" className="button button-outline" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </>
  );
}
