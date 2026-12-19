const PRELOAD_TIMEOUT_MS = 15_000;

/**
 * Loads an image in the background so it can be shown without a blank moment.
 * Resolves false when it fails to load or takes too long; never rejects.
 */
export function preloadImage(src: string, timeoutMs = PRELOAD_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    const finish = (loaded: boolean) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(loaded);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = src;
  });
}
