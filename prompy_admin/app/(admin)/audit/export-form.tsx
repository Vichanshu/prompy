"use client";

import { useActionState } from "react";

import { exportAuditAction, type ExportState } from "./actions";

type Filters = Record<"actor" | "action" | "targetType" | "targetId" | "from" | "to", string>;

/** Exports what is on screen (the same filters) as a CSV, up to 5,000 rows. The file is built in the browser from text the server returned. */
export function ExportForm({ filters }: { filters: Filters }) {
  const [state, run, pending] = useActionState<ExportState, FormData>(exportAuditAction, {});

  function download() {
    if (!state.csv) return;
    const url = URL.createObjectURL(new Blob([state.csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = state.name ?? "prompy-audit.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <form action={run} className="form-inline">
      {Object.entries(filters).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" className="button" disabled={pending}>
        {pending ? "Preparing…" : "Export to CSV"}
      </button>
      {state.csv ? (
        <button type="button" className="link-button" onClick={download}>
          Download {state.rows} rows
        </button>
      ) : null}
      {state.error ? (
        <span role="alert" className="form-error">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
