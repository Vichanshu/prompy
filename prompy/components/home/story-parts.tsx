/** Shared hand-drawn pieces for the "How Prompy Works" story. */

/** Wobbly-ink filter, defined once and referenced by every panel. */
export function InkFilters() {
  return (
    <svg className="story-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="story-ink" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="1.2" />
        </filter>
        <radialGradient id="story-glow">
          <stop offset="0" className="story-glow-stop" stopOpacity="0.95" />
          <stop offset="1" className="story-glow-stop" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** A limb drawn as an outlined tube: ink underneath, colour on top. */
export function Arm({ d }: { d: string }) {
  return (
    <>
      <path className="arm-ink" d={d} />
      <path className="arm-fill" d={d} />
    </>
  );
}

/** A hand: skin-coloured circle with an ink outline. */
export function Hand({ x, y, r = 6 }: { x: number; y: number; r?: number }) {
  return <circle className="st-feature st-thin fl-skin-solid" cx={x} cy={y} r={r} />;
}

/** Little coloured bits floating up, for the happy moments. */
export function Confetti({ items }: { items: { x: number; y: number; c: "coral" | "butter" | "blue" | "mint"; d: number }[] }) {
  return (
    <g>
      {items.map((it, i) => (
        <circle
          key={i}
          className={`st-conf st-conf-${it.d} fl-${it.c}-solid`}
          cx={it.x}
          cy={it.y}
          r={i % 2 ? 3 : 4}
        />
      ))}
    </g>
  );
}

/** Hand-drawn question mark centred on its own origin; place with a transform. */
export function Question({ className = "" }: { className?: string }) {
  return (
    <g className={className}>
      <path className="st-ink" d="M0 0 C -1 -13 19 -14 18 -2 C 17 8 8 9 8 20" />
      <path className="st-ink" d="M8 29 L8.6 30" />
    </g>
  );
}

/** Four-point sparkle; blue or ink. */
export function Sparkle({
  x,
  y,
  s = 10,
  blue = false,
  className = "",
}: {
  x: number;
  y: number;
  s?: number;
  blue?: boolean;
  className?: string;
}) {
  return (
    <path
      className={`${blue ? "st-blue" : "st-ink"} st-thin ${className}`}
      d={`M${x} ${y - s} Q${x + 1} ${y - 1} ${x + s} ${y} Q${x + 1} ${y + 1} ${x} ${y + s} Q${x - 1} ${y + 1} ${x - s} ${y} Q${x - 1} ${y - 1} ${x} ${y - s} Z`}
    />
  );
}

/** Short radiating strokes ("starburst") around a point. */
export function Burst({
  x,
  y,
  r1 = 8,
  r2 = 18,
  n = 8,
  className = "",
}: {
  x: number;
  y: number;
  r1?: number;
  r2?: number;
  n?: number;
  className?: string;
}) {
  const rays = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + 0.3;
    const len = i % 2 ? r2 - 4 : r2;
    return `M${(x + Math.cos(a) * r1).toFixed(1)} ${(y + Math.sin(a) * r1).toFixed(1)} L${(x + Math.cos(a) * len).toFixed(1)} ${(y + Math.sin(a) * len).toFixed(1)}`;
  });
  return <path className={`st-ink st-thin ${className}`} d={rays.join(" ")} />;
}

/** The character's head, hair (bun, bangs, long sides) and earrings; shared by every panel. */
export function Head() {
  return (
    <g>
      {/* colour layer */}
      <g className="fl-layer">
        <path className="fl fl-hair" d="M94 118 C 88 82 118 66 134 70 C 154 66 180 86 172 122 C 186 150 184 186 168 210 C 163 200 163 192 163 190 L 105 190 C 105 194 103 200 98 208 C 82 184 82 150 94 118 Z" />
        <g className="st-sway">
          <path className="fl fl-hair" d="M118 72 C 110 50 148 42 150 62 C 152 78 124 82 118 72 Z" />
        </g>
        <path className="fl fl-skin" d="M125 160 L151 160 L153 191 L123 191 Z" />
        <path className="fl fl-skin" d="M130 84 C 98 84 88 118 94 140 C 100 164 124 174 142 168 C 166 160 176 132 170 110 C 164 90 150 82 130 84 Z" />
        <path className="fl fl-hair" d="M134 72 C 124 92 108 104 99 114 L 94 118 C 88 82 118 66 134 70 Z M134 72 C 150 90 160 100 171 110 L 172 122 C 180 86 154 66 134 70 Z" />
        <circle className="fl fl-blush" cx="108" cy="146" r="8" />
        <circle className="fl fl-blush" cx="158" cy="144" r="8" />
      </g>
      {/* ink layer */}
      <g className="st-sway">
        <path className="st-hair-edge" d="M118 72 C 110 50 148 42 150 62 C 152 78 124 82 118 72 Z" />
        <path className="st-feature st-thin" d="M124 62 C 132 52 143 58 137 67" />
      </g>
      <path
        className="st-feature"
        d="M130 84 C 98 84 88 118 94 140 C 100 164 124 174 142 168 C 166 160 176 132 170 110 C 164 90 150 82 130 84 Z"
      />
      <path className="st-hair-edge" d="M94 120 C 88 82 118 66 134 70 C 154 66 180 86 172 122" />
      <path className="st-feature" d="M134 72 C 124 92 108 104 99 114 M134 72 C 150 90 160 100 171 110" />
      <path className="st-hair-edge" d="M94 118 C 82 150 82 184 98 208 M101 122 C 92 150 94 178 105 198" />
      <path className="st-hair-edge" d="M172 120 C 186 150 184 186 168 210 M165 124 C 175 150 173 180 163 198" />
      <path className="st-hair-edge st-thin" d="M104 100 L112 92 M150 88 L158 94 M90 150 L96 158 M90 168 L97 176 M178 150 L172 158 M178 170 L171 178" />
      <circle className="st-feature st-thin fl-butter-solid" cx="95" cy="146" r="2.8" />
      <circle className="st-feature st-thin fl-butter-solid" cx="170" cy="144" r="2.8" />
    </g>
  );
}

/** Neckline and necklace on the sweater. */
export function Neckline({ x = 138, y = 187 }: { x?: number; y?: number }) {
  return (
    <g>
      <path className="st-feature st-thin" d={`M${x - 18} ${y} Q${x} ${y + 16} ${x + 18} ${y}`} />
      <path className="st-feature st-thin" d={`M${x - 10} ${y + 8} Q${x} ${y + 24} ${x + 10} ${y + 8}`} />
      <circle className="st-fill" cx={x} cy={y + 20} r="2" />
    </g>
  );
}
