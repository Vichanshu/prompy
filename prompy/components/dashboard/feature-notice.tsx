import { Info } from "lucide-react";

/** Says plainly that a feature is not connected yet, instead of looking broken. */
export function FeatureNotice({ children }: { children: React.ReactNode }) {
  return (
    <p className="library-alert dashboard-notice">
      <Info size={16} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
