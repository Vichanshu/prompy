"use client";

import { useActionState } from "react";

import { exportAnalyticsAction, type ExportState } from "@/app/(admin)/analytics/actions";
import type { Section } from "@/lib/analytics/sections";

/** Exports the dates on screen. The file is built in the browser from text the server returned. */
export function AnalyticsExport({ section, from, to }: { section: Section; from: string; to: string }) {
  const [state, run, pending] = useActionState<ExportState, FormData>(exportAnalyticsAction, {});

  function download() {
    if (!state.csv) return;
    const url = URL.createObjectURL(new Blob([state.csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = state.name ?? "prompy-analytics.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <form action={run} className="form-inline">
      <input type="hidden" name="section" value={section} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <button type="submit" className="button" disabled={pending}>
        {pending ? "Preparing…" : "Export daily totals to CSV"}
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
