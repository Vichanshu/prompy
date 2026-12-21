import { useId } from "react";
import { BrandMark } from "./brand-mark";
import { LoadingMessage } from "./loading-message";

/**
 * Branded engraved SVG loader: draws the outline, sweeps cobalt edge, then
 * fills solid ink. Uses unique clipPath IDs per instance and drops back to a
 * crisp static mark under prefers-reduced-motion.
 */
export function EngravedLoader({ label = "Loading" }: { label?: string }) {
  const id = useId().replace(/:/g, "");
  const cobaltClipId = `engraved-cobalt-clip-${id}`;
  const inkClipId = `engraved-ink-clip-${id}`;

  return (
    <div className="engraved-loader" role="status">
      <BrandMark />
      <svg className="engraved-svg" viewBox="0 0 240 76" aria-hidden="true">
        <defs>
          <clipPath id={cobaltClipId}>
            <rect className="engraved-cobalt-sweep" x="0" y="0" width="245" height="76" />
          </clipPath>
          <clipPath id={inkClipId}>
            <rect className="engraved-ink-sweep" x="0" y="0" width="245" height="76" />
          </clipPath>
        </defs>
        <text x="14" y="54" className="engraved-word-text engraved-stroke-path">
          prompy
        </text>
        <text
          x="14"
          y="54"
          className="engraved-word-text engraved-blue"
          clipPath={`url(#${cobaltClipId})`}
        >
          prompy
        </text>
        <g clipPath={`url(#${inkClipId})`}>
          <text x="14" y="54" className="engraved-word-text engraved-ink">
            prompy<tspan className="engraved-blue">.</tspan>
          </text>
        </g>
      </svg>
      <span className="engraved-label">{label}…</span>
      <LoadingMessage />
    </div>
  );
}
