import type { CheckoutSessionView } from "@/lib/checkout/client";

/**
 * Opens one gateway's payment window in the browser. There is one file per
 * gateway in this folder; the pay button picks it by the provider name the
 * server returned. Resolving means the window is closed, not that payment
 * succeeded: the server decides that.
 */
export type Launcher = (session: CheckoutSessionView) => Promise<void>;
