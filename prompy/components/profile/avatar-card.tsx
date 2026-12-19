import type { ReactNode } from "react";
import type { AvatarView } from "@/lib/profiles/avatar";

/**
 * The profile picture in a slightly tilted rounded card. Always an <img>:
 * generated SVGs come from our own route and are never placed in the page.
 */
export function AvatarCard({
  avatar,
  name,
  size = "large",
  children,
}: {
  avatar: AvatarView;
  name: string;
  size?: "large" | "medium";
  /** Drawn on top of the picture, for example an upload indicator. */
  children?: ReactNode;
}) {
  const pixels = size === "large" ? 320 : 160;
  return (
    <div className={`profile-avatar-card ${size}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size avatar, same-origin SVG or Cloudinary */}
      <img src={avatar.src} alt={`${name}'s avatar`} width={pixels} height={pixels} decoding="async" />
      {children}
    </div>
  );
}

/** Small round avatar for lists. Decorative: the name is always next to it. */
export function AvatarThumb({ avatar, size = 58 }: { avatar: AvatarView; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- same as above
    <img className="avatar avatar-image" src={avatar.src} alt="" width={size} height={size} loading="lazy" decoding="async" />
  );
}
