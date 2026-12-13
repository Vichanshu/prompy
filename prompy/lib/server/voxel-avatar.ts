import "server-only";
import { randomBytes } from "node:crypto";
import { Avatar, Style } from "@dicebear/core";
import definition from "@dicebear/styles/voxel-art.json" with { type: "json" };
import { isValidSeed, SEED_CHOICES } from "@/lib/profiles/avatar";

/**
 * DiceBear Voxel Art (CC0 artwork, MIT library). The style is parsed once per
 * server instance; the same seed always gives the same picture.
 */
let style: Style<typeof definition> | null = null;

/** SVG markup for a seed, or null for a seed that is not ours. Serve it only as an image. */
export function renderVoxelAvatar(seed: string): string | null {
  if (!isValidSeed(seed)) return null;
  style ??= new Style(definition);
  return new Avatar(style, { seed }).toString();
}

/** A fresh random seed (22 URL-safe characters). */
export const newAvatarSeed = () => randomBytes(16).toString("base64url");

export const avatarSeedChoices = (count = SEED_CHOICES) =>
  Array.from({ length: count }, () => newAvatarSeed());
