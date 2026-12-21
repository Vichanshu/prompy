import { BRAND } from "@/lib/brand";

/** Used by both the full loader and layout-matching route skeletons. */
export function LoadingMessage() {
  return <p className="loading-message">{BRAND.loadingMessage}</p>;
}
