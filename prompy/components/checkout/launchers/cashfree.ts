import type { CheckoutSessionView } from "@/lib/checkout/client";
import type { Launcher } from "./types";

const SDK_URL = "https://sdk.cashfree.com/js/v3/cashfree.js";

type CashfreeInstance = {
  checkout(options: { paymentSessionId: string; redirectTarget: "_modal" }): Promise<unknown>;
};
type CashfreeFactory = (options: { mode: "sandbox" | "production" }) => CashfreeInstance;

declare global {
  interface Window {
    Cashfree?: CashfreeFactory;
  }
}

let loading: Promise<CashfreeFactory> | null = null;

/** Loads Cashfree's browser script once. */
function loadSdk(): Promise<CashfreeFactory> {
  if (window.Cashfree) return Promise.resolve(window.Cashfree);
  loading ??= new Promise<CashfreeFactory>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => (window.Cashfree ? resolve(window.Cashfree) : reject(new Error("sdk missing")));
    script.onerror = () => {
      loading = null;
      reject(new Error("sdk failed to load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Opens Cashfree's checkout in a window over the page. Its result carries no reliable status and is ignored. */
export const openCashfreeCheckout: Launcher = async (session: CheckoutSessionView) => {
  const Cashfree = await loadSdk();
  await Cashfree({ mode: session.environment }).checkout({ paymentSessionId: session.token, redirectTarget: "_modal" });
};
