import { Loader2 } from "lucide-react";

/**
 * Covers the avatar card while a photo is on its way. Decorative: the picker's
 * status line says the same thing to screen readers.
 */
export function AvatarUploadOverlay() {
  return (
    <span className="avatar-upload-overlay" aria-hidden="true">
      <Loader2 size={28} className="spin" />
      Uploading…
    </span>
  );
}
