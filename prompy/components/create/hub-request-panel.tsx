"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Send, X } from "lucide-react";
import {
  charCount,
  clipChars,
  HUB_REQUEST_NAME_MAX,
  HUB_REQUEST_REASON_MAX,
  HUB_REQUEST_STATUS_LABEL,
  validateHubRequest,
  type OwnHubRequest,
} from "@/lib/hubs/request-validation";
import { Field } from "./fields";

/**
 * "Request a hub": shown under the hub picker when none of the hubs fits. It sends the
 * name and a short reason to an admin and lists the member's own earlier requests with
 * their outcome. The member keeps writing the prompt meanwhile and picks the closest hub.
 */
export function HubRequestPanel({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [requests, setRequests] = useState<OwnHubRequest[]>([]);
  const nameRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    nameRef.current?.focus();
    return () => {
      mounted.current = false;
    };
  }, []);

  async function loadRequests() {
    try {
      const response = await fetch("/api/me/hub-requests", { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const payload = (await response.json()) as { requests?: OwnHubRequest[] };
      if (mounted.current && Array.isArray(payload.requests)) setRequests(payload.requests);
    } catch {
      // The list is a convenience; the form works without it.
    }
  }
  useEffect(() => {
    void loadRequests();
  }, []);

  // This panel sits inside the editor's form element, so it must not be one itself (a nested
  // form is invalid HTML and would submit the whole editor). The button and Enter call send().
  async function send() {
    if (busy) return;
    const checked = validateHubRequest({ name, reason });
    if (!checked.ok) {
      setError(checked.error);
      setSent(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/me/hub-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checked.data),
      });
      const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (!mounted.current) return;
      if (response.ok) {
        setSent(checked.data.name);
        setName("");
        setReason("");
        void loadRequests();
        return;
      }
      setSent(null);
      setError(typeof payload?.error === "string" && payload.error ? payload.error : "Could not send your request. Try again.");
    } catch {
      if (!mounted.current) return;
      setSent(null);
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <div className="hub-request" role="group" aria-labelledby={headingId}>
      <div className="hub-request-head">
        <div>
          <h3 id={headingId}>Request a new hub</h3>
          <p>
            Can&apos;t find a hub that fits? Tell us what it should be called. An admin reviews every request. Meanwhile,
            pick the closest hub so you can keep going; you can change it later.
          </p>
        </div>
        <button type="button" className="hub-request-close" onClick={onClose} aria-label="Close hub request">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="hub-request-form">
        <Field label="Hub name" required>
          <input
            ref={nameRef}
            value={name}
            onChange={(event) => setName(clipChars(event.target.value, HUB_REQUEST_NAME_MAX))}
            disabled={busy}
            placeholder="e.g. Cooking"
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void send();
              }
            }}
          />
        </Field>
        <Field label="Why is it needed?" required hint="what kind of prompts would go there">
          <textarea
            value={reason}
            onChange={(event) => setReason(clipChars(event.target.value, HUB_REQUEST_REASON_MAX))}
            disabled={busy}
            rows={3}
            placeholder="e.g. Recipe planning and meal prep prompts do not fit Study or Productivity."
          />
          {charCount(reason) > HUB_REQUEST_REASON_MAX * 0.8 && (
            <span className="field-count">
              {charCount(reason)} / {HUB_REQUEST_REASON_MAX}
            </span>
          )}
        </Field>
        {error && (
          <p className="hub-request-error" role="alert">
            {error}
          </p>
        )}
        {sent && (
          <p className="hub-request-sent" role="status">
            Request sent for &ldquo;{sent}&rdquo;. An admin will review it.
          </p>
        )}
        <div className="hub-request-actions">
          <button type="button" className="button button-dark" disabled={busy} onClick={() => void send()}>
            <Send size={14} aria-hidden="true" /> {busy ? "Sending…" : "Send request"}
          </button>
          <button type="button" className="button button-outline" onClick={onClose}>
            Done
          </button>
        </div>
      </div>

      {requests.length > 0 && (
        <div className="hub-request-list">
          <h4>Your requests</h4>
          <ul>
            {requests.map((item) => (
              <li key={item.id}>
                <span className="hub-request-name">{item.name}</span>
                <span className={`hub-request-status status-${item.status}`}>{HUB_REQUEST_STATUS_LABEL[item.status]}</span>
                {item.note && <span className="hub-request-note">{item.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
