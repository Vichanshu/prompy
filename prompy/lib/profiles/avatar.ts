/**
 * Avatar rules shared by pages, routes and tests. Pure: no database, no
 * Cloudinary SDK. A profile shows its uploaded photo when one is stored and
 * Cloudinary is configured, otherwise its generated DiceBear Voxel Art avatar.
 */

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const SEED_CHOICES = 6;

const SEED_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const PUBLIC_ID_PATTERN = /^prompy\/avatars\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{8,64}$/;
const CLOUD_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The one delivery transformation Prompy uses (allow it under strict transformations). */
export const AVATAR_TRANSFORMATION = "c_fill,g_face,w_512,h_512/f_auto/q_auto";

/** Profile columns any author byline needs (name, link, badge and avatar). */
export const authorProfileSelect = {
  handle: true,
  displayName: true,
  isOfficial: true,
  avatarSeed: true,
  avatarKey: true,
  avatarVersion: true,
} as const;

export type ImageFormat = "png" | "jpeg" | "webp";

export type AvatarView = {
  kind: "generated" | "uploaded";
  src: string;
};

export const isValidSeed = (value: unknown): value is string =>
  typeof value === "string" && SEED_PATTERN.test(value);

export const isAvatarPublicId = (value: unknown): value is string =>
  typeof value === "string" && PUBLIC_ID_PATTERN.test(value);

/** Same-origin URL of a generated avatar. The route validates the seed again. */
export const generatedAvatarSrc = (seed: string) => `/avatars/voxel/${encodeURIComponent(seed)}`;

/**
 * Identifies an image by its first bytes, never by its name or Content-Type.
 * Only PNG, JPEG and WebP pass; SVG, GIF, HEIC and everything else return null.
 */
export function sniffImage(bytes: Uint8Array): ImageFormat | null {
  const starts = (offset: number, ...values: number[]) =>
    bytes.length >= offset + values.length && values.every((value, i) => bytes[offset + i] === value);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (starts(0, 0xff, 0xd8, 0xff)) return "jpeg";
  // "RIFF" <size> "WEBP"
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

/** Delivery URL of an uploaded avatar, or null when any part looks wrong. */
export function cloudinaryAvatarUrl(cloudName: string, publicId: string, version: number): string | null {
  if (!CLOUD_NAME_PATTERN.test(cloudName) || !isAvatarPublicId(publicId)) return null;
  if (!Number.isSafeInteger(version) || version <= 0) return null;
  return `https://res.cloudinary.com/${cloudName}/image/upload/${AVATAR_TRANSFORMATION}/v${version}/${publicId}`;
}

export function avatarView(
  profile: { avatarSeed: string; avatarKey: string | null; avatarVersion: number | null },
  cloudName: string | undefined,
): AvatarView {
  if (profile.avatarKey && profile.avatarVersion && cloudName) {
    const src = cloudinaryAvatarUrl(cloudName, profile.avatarKey, profile.avatarVersion);
    if (src) return { kind: "uploaded", src };
  }
  return { kind: "generated", src: generatedAvatarSrc(profile.avatarSeed) };
}
