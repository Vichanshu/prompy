import { cleanEvent, EVENTS, MAX_BATCH, type CleanEvent, type EventName } from "./catalog";
import { createVisit } from "./visit";

/**
 * Sends events from the browser to /api/events (docs/analytics.md). It sends and
 * forgets: nothing here throws, waits or retries, so a blocked endpoint changes
 * nothing for the visitor. Nothing is kept in cookies or browser storage.
 */

const WAIT_MS = 1_000;
/** Events from before start() runs. The rest are dropped: collection is probably off. */
const MAX_WAITING = 20;

let state: "waiting" | "on" | "off" = "waiting";
let queue: CleanEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (state !== "on") return;
  while (queue.length) {
    const body = JSON.stringify({ events: queue.splice(0, MAX_BATCH) });
    // keepalive: the request outlives the page when the visitor leaves.
    fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  }
}

export function track(name: EventName, data: Record<string, unknown>): void {
  if (state === "off") return;
  try {
    const event = cleanEvent({ id: crypto.randomUUID(), name, version: EVENTS[name].version, data }, "browser");
    if (!event || (state === "waiting" && queue.length >= MAX_WAITING)) return;
    queue.push(event);
    if (state === "on") timer ??= setTimeout(flush, WAIT_MS);
  } catch {
    // An old browser or an insecure page: no event.
  }
}

export const visit = createVisit(track);

/** Called once by <Analytics />, which is on the page only while collection is on. */
export function start(): void {
  if (state !== "waiting") return;
  const signals = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (signals.webdriver || signals.doNotTrack === "1" || signals.globalPrivacyControl) {
    state = "off";
    queue = [];
    return;
  }
  state = "on";
  if (queue.length) timer = setTimeout(flush, WAIT_MS);
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

const loadedAt = typeof window === "undefined" ? "" : window.location.href;

/** Whether the tab was loaded on this address by a refresh or the browser's back button. */
export const wasReloaded = (): boolean => {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return (entry?.type === "reload" || entry?.type === "back_forward") && window.location.href === loadedAt;
};
