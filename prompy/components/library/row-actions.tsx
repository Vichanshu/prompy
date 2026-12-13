"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { deleteOwnPrompt, setPromptVisibility, type ActionResult } from "@/lib/library/client";
import { describeMissing } from "@/lib/library/readiness";
import type { LibraryItem, LibraryScope } from "@/lib/library/types";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * Buttons on one library row. Only one request runs at a time per row (a ref
 * blocks a second click before React re-renders), and the server decides
 * everything: after any change the page is re-read from the server.
 */
export function RowActions({ item, scope }: { item: LibraryItem; scope: LibraryScope }) {
  const router = useRouter();
  const busy = useRef(false);
  const focusResults = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);

  const run = async (action: () => Promise<ActionResult>, onDone?: () => void) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    const result = await action();
    busy.current = false;
    setPending(false);
    if (!result.ok) {
      const detail = result.missing?.length ? ` Add ${describeMissing(result.missing)} first.` : "";
      setMessage(result.missing?.length ? `Not ready yet.${detail}` : result.message);
      return;
    }
    onDone?.();
    router.refresh();
  };

  if (scope === "published") {
    return (
      <div className="local-item-actions">
        <Link href={`/prompt/${item.slug}`} className="button button-outline">
          View <ArrowUpRight size={16} aria-hidden="true" />
          <span className="sr-only"> {item.title}</span>
        </Link>
      </div>
    );
  }

  const canMarkReady = item.missing.length === 0;
  const hintId = `missing-${item.id}`;
  const toggle = scope === "private" ? "public" : "private";

  return (
    <div className="local-item-actions">
      <Link href={`/create?edit=${encodeURIComponent(item.id)}`} className="button button-outline">
        <Pencil size={16} aria-hidden="true" /> Edit<span className="sr-only"> {item.title}</span>
      </Link>
      <button
        type="button"
        className="button button-outline"
        disabled={pending || (scope === "private" && !canMarkReady)}
        aria-describedby={scope === "private" && !canMarkReady ? hintId : undefined}
        onClick={() => run(() => setPromptVisibility(item.id, toggle))}
      >
        {scope === "private" ? "Mark ready to publish" : "Move back to private"}
        <span className="sr-only"> {item.title}</span>
      </button>
      <button
        type="button"
        className="delete-local-button"
        aria-label={`Delete ${item.title}`}
        disabled={pending}
        onClick={() => {
          setMessage("");
          setConfirming(true);
        }}
      >
        <Trash2 size={18} aria-hidden="true" />
      </button>
      {scope === "private" && !canMarkReady && (
        <p id={hintId} className="row-hint">
          Add {describeMissing(item.missing)} to mark this ready.
        </p>
      )}
      <p role="status" className="row-hint form-error">
        {confirming ? "" : message}
      </p>
      <ConfirmDialog
        open={confirming}
        title="Delete this prompt?"
        confirmLabel="Delete permanently"
        pending={pending}
        error={confirming ? message : ""}
        onClosed={() => {
          if (!focusResults.current) return;
          focusResults.current = false;
          document.getElementById("library-results")?.focus();
        }}
        onCancel={() => {
          setConfirming(false);
          setMessage("");
        }}
        onConfirm={() =>
          run(
            () => deleteOwnPrompt(item.id),
            () => {
              // The modal still makes the page inert; focus moves once it has closed.
              focusResults.current = true;
              setConfirming(false);
            },
          )
        }
      >
        <p>
          “{item.title}” and its saved example will be removed for good. This can&apos;t be undone.
        </p>
      </ConfirmDialog>
    </div>
  );
}
