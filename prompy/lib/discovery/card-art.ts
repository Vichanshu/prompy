/**
 * Cover art for prompt cards. Each prompt gets one image from a fixed set,
 * picked from a hash of its id, so the same prompt shows the same image on
 * every render, on the server and in the browser alike (no hydration mismatch).
 */
export const PROMPT_CARD_IMAGES = [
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

/** The card image for a prompt, stable for a given prompt id. */
export function promptCardImage(promptId: string): string {
  return PROMPT_CARD_IMAGES[hashString(promptId) % PROMPT_CARD_IMAGES.length];
}
