import { Arm, Hand, Head, Neckline, Question } from "./story-parts";

/** Panel 1: stuck at the desk, tangled thoughts, empty input box. */
export function StuckPanel() {
  return (
    <svg viewBox="0 8 420 292" role="img" aria-label="A woman at a desk with her chin on one hand, puzzled by an empty input box on a laptop, surrounded by tangled scribbles and question marks.">
      <g filter="url(#story-ink)">
        <circle className="fl fl-blob st-blob" cx="330" cy="86" r="56" />
        <circle className="fl fl-blob st-blob st-delay" cx="40" cy="190" r="30" />

        {/* colour layer for the scene */}
        <g className="fl-layer">
          <path className="fl fl-desk-front" d="M-6 272 C 140 270 280 276 426 272 L426 306 L-6 306 Z" />
          <path className="fl fl-wood" d="M-6 263 C 120 258 300 267 426 262 L 426 272 C 280 276 140 270 -6 272 Z" />
          <path className="fl fl-sweater" d="M94 262 C 92 214 100 190 126 186 L152 186 C 178 190 186 214 184 262 Z" />
          <path className="fl fl-skin" d="M128 168 L126 186 L152 186 L150 166 Z" />
          <path className="fl fl-note" d="M246 262 L246 238 L306 240 L306 262 Z" />
          <path className="fl fl-screen" d="M250 236 L 262 222 L 312 226 L 304 240 Z" />
          <path className="fl fl-screen" d="M318 168 L406 168 L406 246 L318 246 Z" />
          <path className="fl fl-metal" d="M306 250 L414 250 L408 262 L312 262 Z" />
          <path className="fl fl-input" d="M332 198 L394 198 L394 220 L332 220 Z" />
        </g>

        {/* tangled thoughts */}
        <g className="st-fidget">
          <path className="st-ink" d="M66 56 C 96 14 152 30 120 58 C 88 80 56 32 108 26 C 160 20 176 62 130 62 C 98 64 92 34 126 40 C 150 44 148 70 118 68" />
          <path className="st-ink st-thin" d="M60 70 C 80 40 110 50 100 70 M150 30 C 176 22 190 44 170 54" />
        </g>
        <g className="st-bounce">
          <g transform="translate(190 34)"><Question /></g>
        </g>
        <g className="st-bounce st-delay">
          <g transform="translate(36 90) scale(0.8)"><Question /></g>
        </g>
        <g className="st-bounce st-delay-2">
          <g transform="translate(214 92) scale(0.7)"><Question /></g>
        </g>
        <circle className="st-ink st-thin" cx="178" cy="78" r="3" />
        <circle className="st-ink st-thin" cx="190" cy="66" r="4.5" />

        <g className="st-bob">
          <Head />
          <path className="st-feature" d="M110 110 L130 117 M162 110 L142 117 M125 148 q6 -6 12 0 t12 0" />
          <circle className="st-fill st-eye" cx="124" cy="127" r="2.6" />
          <circle className="st-fill st-eye" cx="150" cy="127" r="2.6" />
          <path className="st-feature st-thin" d="M119 124 l-4 -3 M155 124 l4 -3" />
          <path className="fl-sweat st-sweat" d="M172 112 C 168 120 168 124 172 124 C 176 124 176 120 172 112 Z" />
        </g>
        <Neckline />

        <path className="st-feature" d="M94 262 C 92 214 100 190 126 186 L152 186 C 178 190 186 214 184 262" />
        <path className="st-feature st-thin" d="M108 226 L120 214 M112 242 L128 224 M150 232 L164 218 M156 248 L172 232" />

        <Arm d="M100 198 C 88 226 96 248 106 254 C 108 222 122 192 134 170" />
        <Hand x={136} y={166} />
        <g className="st-pen">
          <Arm d="M178 200 C 196 214 204 232 208 248 L 238 254" />
          <path className="st-ink" d="M238 248 L 254 262" />
          <Hand x={242} y={252} />
        </g>

        <path className="st-ink" d="M-6 263 C 120 258 300 267 426 262 M-6 272 C 140 270 280 276 426 272" />
        <path className="st-feature" d="M246 262 L246 238 L306 240 L306 262 M246 251 L306 252 M246 244 L302 245" />
        <path className="st-ink" d="M250 236 L 262 222 L 312 226 L 304 240" />
        <path className="st-ink st-thin" d="M268 230 L296 231 M270 236 L290 237" />
        <path className="st-ink" d="M318 168 L406 168 L406 246 L318 246 Z M306 250 L414 250 L408 262 L312 262 Z" />
        <path className="st-ink st-thin" d="M332 198 L394 198 L394 220 L332 220 Z" />
        <path className="st-ink st-blink" d="M339 203 L339 215" />
      </g>
    </svg>
  );
}
