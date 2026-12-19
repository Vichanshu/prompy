/**
 * A horizontal bar, `percent` wide. Drawn as SVG because the Content-Security-Policy blocks
 * inline `style`, so a width set that way is lost when the page first loads.
 */
export function Bar({ percent, color, className = "bar-track" }: { percent: number; color?: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect className="bar-fill" width={Math.max(0, Math.min(100, percent))} height="10" fill={color} />
    </svg>
  );
}
