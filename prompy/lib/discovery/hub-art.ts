/**
 * Hub artwork. A hub's image_key names a file in /public/images; each starting hub
 * has its own photo there (`hub-<slug>.webp`), and an unknown key shows the default.
 */
const DEFAULT_IMAGE = "/images/categories.webp";

const SAFE_KEY = /^[a-z0-9][a-z0-9_-]*\.(webp|png|jpe?g|svg)$/i;

export function hubImage(imageKey: string | null | undefined): string {
  return imageKey && SAFE_KEY.test(imageKey)
    ? `/images/${imageKey}`
    : DEFAULT_IMAGE;
}
