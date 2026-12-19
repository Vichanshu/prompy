import type { Launcher } from "./types";
import { openCashfreeCheckout } from "./cashfree";

/** Adding a gateway: add its launcher file and one line here. */
const launchers: Record<string, Launcher> = {
  cashfree: openCashfreeCheckout,
};

export const launcherFor = (provider: string): Launcher | null =>
  Object.hasOwn(launchers, provider) ? launchers[provider] : null;
