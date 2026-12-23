/**
 * The output image a prompt card shows. A card previews what the prompt
 * produces: the image of its first saved example output when there is one.
 *
 * Demo phase: most prompts have no output image yet, so they stand in with one
 * of a fixed set of demo outputs, picked from a hash of the prompt id. A prompt
 * keeps the same demo output on every page and render, on the server and in the
 * browser alike (no hydration mismatch). Remove DEMO_OUTPUT_IMAGES once real
 * outputs are in place.
 */
import { safeHttpsUrl } from "@/lib/prompt-detail/output";

export const DEMO_OUTPUT_IMAGES = [
  "https://i.pinimg.com/1200x/2e/93/02/2e9302acb2ea4f0e5eb53b90e8db4ceb.jpg",
  "https://i.pinimg.com/736x/1e/ea/91/1eea9109716a9b21495cc5b5541edf31.jpg",
  "https://i.pinimg.com/736x/55/98/ca/5598caa1983202f690f713045d26c12f.jpg",
  "https://i.pinimg.com/736x/a4/1a/20/a41a201398c4630607ec7f636dcb2b15.jpg",
  "https://i.pinimg.com/736x/c9/d0/e6/c9d0e6b0bf0630fe86dad46261507496.jpg",
] as const;

/** 32-bit FNV-1a: small, fast and spreads short ids evenly. */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** The demo output for a prompt, stable for a given prompt id. */
export function demoOutputImage(promptId: string): string {
  return DEMO_OUTPUT_IMAGES[hashString(promptId) % DEMO_OUTPUT_IMAGES.length];
}

/** The prompt's own output image if it is a safe https URL, else its demo output. */
export function cardOutputImage(promptId: string, outputImageUrl: string | null | undefined): string {
  return safeHttpsUrl(outputImageUrl) ?? demoOutputImage(promptId);
}

/** A quoted CSS URL, including paths with parentheses, quotes or backslashes. */
export function cssImageUrl(url: string): string {
  return `url("${url.replace(/[\\"\n\r\f]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)}")`;
}
