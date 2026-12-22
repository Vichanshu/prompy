"use client";

import { useRef, useState } from "react";
import { ImageUp, Loader2, RotateCcw, Shuffle } from "lucide-react";
import { MAX_AVATAR_BYTES, type AvatarView } from "@/lib/profiles/avatar";
import { preloadImage } from "@/lib/profiles/preload-image";
import { AvatarCard } from "./avatar-card";
import { AvatarUploadOverlay } from "./avatar-upload-overlay";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

type Choice = { seed: string; src: string };

type Result = { avatar?: AvatarView; choices?: Choice[]; error?: string; notice?: string };

async function call(url: string, init: RequestInit): Promise<Result> {
  try {
    const response = await fetch(url, init);
    const body = (await response.json().catch(() => null)) as {
      profile?: { avatar?: AvatarView };
      choices?: Choice[];
      error?: string;
    } | null;
    if (!response.ok) return { error: body?.error ?? "Something went wrong. Try again." };
    return { avatar: body?.profile?.avatar, choices: body?.choices };
  } catch {
    return { error: "Could not reach Prompy. Check your connection." };
  }
}

/** Sends the photo, then waits until the saved picture can be shown. */
async function uploadPhoto(file: File): Promise<Result> {
  const result = await call("/api/me/avatar", {
    method: "POST",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!result.avatar || (await preloadImage(result.avatar.src))) return result;
  return { ...result, notice: "Photo saved, but it is slow to load. Reload the page to see it." };
}

/**
 * Generated avatar choices, photo upload and reset. Only the newest request's
 * answer is applied, so slow responses never overwrite a later choice.
 */
export function AvatarPicker({
  name,
  initial,
  uploadEnabled,
  onChange,
}: {
  name: string;
  initial: AvatarView;
  uploadEnabled: boolean;
  onChange?: () => void;
}) {
  const [avatar, setAvatar] = useState(initial);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const latest = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  async function run(work: () => Promise<Result>, done: string, isUpload = false) {
    const request = ++latest.current;
    setBusy(true);
    setUploading(isUpload);
    setError("");
    setStatus(isUpload ? "Uploading your photo…" : "");
    const result = await work();
    if (request !== latest.current) return;
    setBusy(false);
    setUploading(false);
    setStatus("");
    if (result.error) return setError(result.error);
    if (result.choices) setChoices(result.choices);
    if (result.avatar) {
      setAvatar(result.avatar);
      setChoices([]);
      onChange?.();
    }
    if (result.notice || done) setStatus(result.notice ?? done);
  }

  const shuffle = () => run(() => call("/api/me/avatar/seed", { method: "GET" }), "");
  const pick = (seed: string) =>
    run(
      () =>
        call("/api/me/avatar/seed", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seed }),
        }),
      "Avatar saved.",
    );
  const reset = () => run(() => call("/api/me/avatar", { method: "DELETE" }), "Using your generated avatar again.");

  function upload(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError("Choose a PNG, JPEG or WebP image.");
    if (file.size > MAX_AVATAR_BYTES) return setError("Choose an image under 2 MB.");
    void run(() => uploadPhoto(file), "Photo uploaded.", true);
  }

  return (
    <div className="avatar-picker" aria-busy={busy}>
      <AvatarCard avatar={avatar} name={name} size="medium">
        {uploading && <AvatarUploadOverlay />}
      </AvatarCard>
      <div className="avatar-picker-actions">
        <button type="button" className="button button-outline" onClick={() => void shuffle()} disabled={busy}>
          <Shuffle size={15} aria-hidden="true" /> Shuffle generated avatars
        </button>
        {uploadEnabled ? (
          <>
            <button
              type="button"
              className="button button-outline"
              onClick={() => fileInput.current?.click()}
              disabled={busy}
            >
              {uploading ? (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              ) : (
                <ImageUp size={15} aria-hidden="true" />
              )}
              {uploading ? "Uploading…" : "Upload photo"}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => upload(event.target.files?.[0])}
            />
          </>
        ) : (
          <p className="avatar-note">Photo upload is not switched on yet.</p>
        )}
        {avatar.kind === "uploaded" && (
          <button type="button" className="button button-outline" onClick={() => void reset()} disabled={busy}>
            <RotateCcw size={15} aria-hidden="true" /> Use generated avatar
          </button>
        )}
        {uploadEnabled && <p className="avatar-note">PNG, JPEG or WebP, up to 2 MB.</p>}
      </div>
      {choices.length > 0 && (
        <fieldset className="avatar-choices">
          <legend>Pick a generated avatar</legend>
          {choices.map((choice, index) => (
            <button
              key={choice.seed}
              type="button"
              className="avatar-choice"
              onClick={() => void pick(choice.seed)}
              disabled={busy}
              aria-label={`Use generated avatar ${index + 1}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- same-origin generated SVG */}
              <img src={choice.src} alt="" width={88} height={88} />
            </button>
          ))}
        </fieldset>
      )}
      <p role="alert" className="form-error">
        {error}
      </p>
      <p role="status" className="success-text">
        {status}
      </p>
    </div>
  );
}
