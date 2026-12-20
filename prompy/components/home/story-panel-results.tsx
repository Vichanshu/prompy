import { Arm, Burst, Confetti, Hand, Head, Neckline, Sparkle } from "./story-parts";

/** Panel 3: structured results rise from the laptop; relaxed with coffee. */
export function ResultsPanel() {
  return (
    <svg viewBox="0 8 420 292" role="img" aria-label="Neat sketched pages with a revision table, a checklist and bullet notes rise out of the laptop while the woman leans back, smiling with a coffee mug.">
      <g filter="url(#story-ink)">
        <circle className="fl fl-blob st-blob" cx="70" cy="70" r="46" />
        <circle className="fl fl-blob st-blob st-delay" cx="214" cy="60" r="30" />

        <g className="fl-layer">
          <path className="fl fl-desk-front" d="M-6 272 C 140 270 280 276 426 272 L426 306 L-6 306 Z" />
          <path className="fl fl-wood" d="M-6 263 C 120 258 300 267 426 262 L 426 272 C 280 276 140 270 -6 272 Z" />
          <path className="fl fl-sweater" d="M80 262 C 78 214 92 194 118 190 L148 188 C 176 192 186 214 186 262 Z" />
          <path className="fl fl-skin" d="M120 170 L116 190 L148 188 L146 168 Z" />
          <path className="fl fl-screen" d="M268 180 L408 180 L408 246 L268 246 Z" />
          <path className="fl fl-metal" d="M256 250 L418 250 L412 262 L262 262 Z" />
        </g>

        {/* pages spring out of the laptop, then drift */}
        <g className="st-rise st-rise-1"><g className="st-drift">
          <g transform="rotate(-6 288 110)">
            <path className="fl fl-card" d="M258 70 L318 70 L318 152 L258 152 Z" />
            <path className="fl fl-butter" d="M258 70 L318 70 L318 84 L258 84 Z" />
            <path className="st-ink" d="M258 70 L318 70 L318 152 L258 152 Z" />
            <path className="st-ink st-thin" d="M258 84 L318 84 M258 100 L318 100 M258 116 L318 116 M258 132 L318 132 M278 70 L278 152 M298 70 L298 152" />
          </g>
        </g></g>
        <g className="st-rise st-rise-2"><g className="st-drift st-delay">
          <g transform="rotate(5 380 130)">
            <path className="fl fl-card" d="M350 96 L412 96 L412 176 L350 176 Z" />
            <path className="st-ink" d="M350 96 L412 96 L412 176 L350 176 Z" />
            <path className="st-ink st-thin" d="M366 112 L404 112 M366 126 L400 126 M366 140 L404 140 M366 154 L396 154" />
            <circle className="fl-coral-solid" cx="358" cy="112" r="2.4" />
            <circle className="fl-coral-solid" cx="358" cy="126" r="2.4" />
            <circle className="fl-coral-solid" cx="358" cy="140" r="2.4" />
            <circle className="fl-coral-solid" cx="358" cy="154" r="2.4" />
          </g>
        </g></g>
        <g className="st-rise st-rise-3"><g className="st-drift st-delay-2">
          <path className="fl fl-card" d="M318 40 L380 40 L380 124 L318 124 Z" />
          <path className="fl fl-mint" d="M322 50 L376 50 L376 62 L322 62 Z M322 82 L376 82 L376 94 L322 94 Z" />
          <path className="st-ink" d="M318 40 L380 40 L380 124 L318 124 Z" />
          <path className="st-blue st-thin st-check" d="M326 56 l3 4 l6 -8 M326 72 l3 4 l6 -8 M326 88 l3 4 l6 -8 M326 104 l3 4 l6 -8" />
          <path className="st-ink st-thin" d="M342 56 L372 56 M342 72 L368 72 M342 88 L372 88 M342 104 L364 104" />
        </g></g>
        <g className="st-drift">
          <Sparkle x={246} y={52} s={9} blue className="st-twinkle" />
          <Sparkle x={398} y={56} s={8} blue className="st-twinkle st-delay" />
          <Burst x={290} y={34} r1={5} r2={13} n={7} className="st-pulse" />
          <Burst x={404} y={196} r1={5} r2={12} n={6} className="st-pulse st-delay" />
          <Sparkle x={244} y={130} s={6} className="st-twinkle st-delay-2" />
        </g>
        <Confetti items={[
          { x: 250, y: 170, c: "coral", d: 1 },
          { x: 300, y: 176, c: "butter", d: 2 },
          { x: 392, y: 180, c: "blue", d: 3 },
          { x: 340, y: 178, c: "mint", d: 1 },
        ]} />

        <g className="st-bob st-lean">
          <g transform="rotate(-9 130 170)">
            <Head />
            <path className="st-feature" d="M110 124 Q120 116 130 124 M142 124 Q152 116 162 124 M118 144 Q138 164 160 142" />
            <path className="st-feature st-thin" d="M104 140 l8 -3 M168 138 l-8 -3 M109 123 l-4 -2 M163 123 l4 -2" />
          </g>
        </g>
        <path className="st-feature" d="M120 170 L116 190 M146 168 L148 188 M80 262 C 78 214 92 194 118 190 L148 188 C 176 192 186 214 186 262" />
        <path className="st-feature st-thin" d="M102 226 L114 214 M108 244 L124 226 M152 232 L166 218" />
        <Neckline x={132} y={189} />

        <Arm d="M92 204 C 66 194 64 150 94 132" />
        <Hand x={99} y={136} />
        <path className="fl fl-coral" d="M196 186 L 226 186 L 224 216 L 198 216 Z" />
        <path className="st-feature" d="M196 186 L 226 186 L 224 216 L 198 216 Z" />
        <path className="st-ink" d="M226 192 C 240 192 240 210 225 210" />
        <path className="st-ink st-thin st-steam" d="M204 176 C 198 168 210 164 204 156 M216 176 C 210 168 222 164 216 156" />
        <Arm d="M178 200 C 196 216 200 230 204 232 C 212 224 214 214 210 208" />
        <Hand x={210} y={206} r={5} />

        <path className="st-ink" d="M-6 263 C 120 258 300 267 426 262 M-6 272 C 140 270 280 276 426 272" />
        <path className="st-ink" d="M268 180 L408 180 L408 246 L268 246 Z M256 250 L418 250 L412 262 L262 262 Z" />
        <path className="st-ink st-thin" d="M284 194 L392 194 M284 206 L376 206 M284 218 L384 218 M284 230 L360 230" />
      </g>
    </svg>
  );
}
