import type { AvatarView } from "@/lib/profiles/avatar";

/**
 * A creator's avatar in a byline, or their initials when there is no profile
 * (sample-catalog cards, deleted creators). Decorative: the name is beside it.
 */
export function AuthorAvatar({
  avatar,
  initials,
  size = "small",
}: {
  avatar: AvatarView | null;
  initials: string;
  size?: "small" | "regular";
}) {
  const className = size === "small" ? "avatar small" : "avatar";
  if (!avatar) {
    return (
      <span className={className} aria-hidden="true">
        {initials}
      </span>
    );
  }
  const pixels = size === "small" ? 29 : 58;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- same-origin SVG or Cloudinary photo
    <img
      className={`${className} avatar-image`}
      src={avatar.src}
      alt=""
      width={pixels}
      height={pixels}
      loading="lazy"
      decoding="async"
    />
  );
}
