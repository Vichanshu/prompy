import { Arm, Burst, Confetti, Hand, Head, Neckline, Sparkle } from "./story-parts";

/** Panel 2: the "aha": opens Prompy and copies a ready-made prompt. */
export function AhaPanel() {
  return (
    <svg viewBox="0 8 420 292" role="img" aria-label="The same woman smiling with raised eyebrows as she opens Prompy on the laptop, finds a prompt preview and clicks the Copy Prompt button.">
      <g filter="url(#story-ink)">
        <circle className="st-glow" cx="132" cy="120" r="96" fill="url(#story-glow)" />

        <g className="fl-layer">
          <path className="fl fl-desk-front" d="M-6 272 C 140 270 280 276 426 272 L426 306 L-6 306 Z" />
          <path className="fl fl-wood" d="M-6 263 C 120 258 300 267 426 262 L 426 272 C 280 276 140 270 -6 272 Z" />
          <path className="fl fl-sweater" d="M94 262 C 92 214 100 190 126 186 L152 186 C 178 190 186 214 184 262 Z" />
          <path className="fl fl-skin" d="M128 168 L126 186 L152 186 L150 166 Z" />
          <path className="fl fl-screen" d="M254 120 L410 120 L410 246 L254 246 Z" />
          <path className="fl fl-metal" d="M242 250 L420 250 L412 262 L250 262 Z" />
          <path className="fl fl-card" d="M268 154 L396 154 L396 204 L268 204 Z" />
        </g>

        <path className="st-ink st-thin st-faint" d="M40 70 C 56 50 78 54 70 70 M96 40 C 112 24 140 32 124 48" strokeDasharray="3 6" />
        <g className="st-pulse"><Burst x={132} y={120} r1={62} r2={80} n={9} /></g>
        <g className="st-bob">
          <Head />
          <path className="st-feature" d="M110 106 Q120 98 130 105 M142 105 Q152 98 162 106 M120 144 Q138 162 158 142" />
          <circle className="st-fill st-eye" cx="122" cy="122" r="3.2" />
          <circle className="st-fill st-eye" cx="150" cy="122" r="3.2" />
          <path className="st-feature st-thin" d="M117 119 l-4 -3 M155 119 l4 -3" />
        </g>
        <Neckline />
        <path className="st-feature" d="M94 262 C 92 214 100 190 126 186 L152 186 C 178 190 186 214 184 262" />
        <path className="st-feature st-thin" d="M108 226 L120 214 M112 242 L128 224 M150 232 L164 218" />
        <Arm d="M100 198 C 88 226 98 248 124 254" />
        <Hand x={127} y={254} />
        <Arm d="M178 200 C 206 216 236 236 262 248" />
        <Hand x={266} y={251} />

        <path className="st-ink" d="M-6 263 C 120 258 300 267 426 262 M-6 272 C 140 270 280 276 426 272" />
        <path className="st-ink" d="M254 120 L410 120 L410 246 L254 246 Z M242 250 L420 250 L412 262 L250 262 Z" />
        <text className="story-logo" x="268" y="140">prompy<tspan className="st-blue-fill">.</tspan></text>
        <path className="st-ink st-thin" d="M268 154 L396 154 L396 204 L268 204 Z M278 166 L336 166 M278 176 L384 176 M278 186 L370 186 M278 195 L350 195" />

        <g className="st-press">
          <path className="st-btn-fill" d="M300 212 L380 212 L380 236 L300 236 Z" />
          <text className="story-btn" x="340" y="228" textAnchor="middle">Copy Prompt</text>
        </g>
        <circle className="st-ripple" cx="340" cy="224" r="10" />
        <g className="st-toast">
          <path className="st-toast-bg" d="M334 124 L402 124 L402 142 L334 142 Z" />
          <text className="story-toast" x="368" y="137" textAnchor="middle">✓ Copied</text>
        </g>
        <g className="st-cursor-move">
          <path className="st-blue-fill st-cursor" d="M340 224 L340 242 L344.5 238 L348 246 L351 244.5 L347.5 236.5 L353.5 236.5 Z" />
        </g>

        <Sparkle x={236} y={104} s={9} blue className="st-twinkle" />
        <Sparkle x={60} y={150} s={7} className="st-twinkle st-delay" />
        <Confetti items={[
          { x: 210, y: 90, c: "coral", d: 1 },
          { x: 70, y: 110, c: "blue", d: 2 },
          { x: 220, y: 170, c: "butter", d: 3 },
          { x: 40, y: 210, c: "mint", d: 1 },
        ]} />
      </g>
    </svg>
  );
}
