"use client";

import { useState } from "react";
import type { AvatarView } from "@/lib/profiles/avatar";

/** Decorative image and visible username inside the labelled account-menu button. */
export function AccountIdentity({ avatar, label, name }: { avatar?: AvatarView; label: string; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = avatar?.src;
  const initial = name.trim().charAt(0).toUpperCase() || "?";

  return (
    <>
      <span className="account-avatar" aria-hidden="true">
        {src && failedSrc !== src ? (
          // Same-origin generated SVG or the profile's Cloudinary delivery URL.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" width={28} height={28} decoding="async" onError={() => setFailedSrc(src)} />
        ) : initial}
      </span>
      <span className="account-label">{label}</span>
    </>
  );
}
