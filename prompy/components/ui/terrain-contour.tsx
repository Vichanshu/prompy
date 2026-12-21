"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useTheme } from "@/components/providers/theme-provider";
import { BRAND } from "@/lib/brand";
import {
  ArrowRight,
  Code,
  GraduationCap,
  Palette,
  Play,
  Search,
  Zap,
} from "lucide-react";

/**
 * TOPOGRAPHIC CONTOUR SURFACE — EDITORIAL LANDING ENGINE
 * A responsive React component featuring a real-time halftone topographic
 * contour canvas paired with a light frosted glass hero card, quick-topic
 * discovery pills, and smooth cursor ripple distortion.
 */

type MapColours = { field: string; dots: string };

/** The map is drawn in the theme's own colours (styles/theme.css). */
function readMapColours(): MapColours {
  const css = getComputedStyle(document.documentElement);
  return {
    field: css.getPropertyValue("--hero-field").trim(),
    dots: css.getPropertyValue("--ink").trim(),
  };
}

export default function TerrainContour({
  hubSlugs = [],
}: {
  hubSlugs?: readonly string[];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { theme } = useTheme();
  const coloursRef = useRef<MapColours | null>(null);
  // Draws one still frame; set while reduced motion is on (no animation loop).
  const repaintStillRef = useRef<(() => void) | null>(null);

  // Re-read the colours whenever the theme changes; the next frame uses them,
  // and a still (reduced-motion) canvas repaints once straight away.
  useEffect(() => {
    coloursRef.current = readMapColours();
    repaintStillRef.current?.();
  }, [theme]);

  const hubSet = new Set(hubSlugs);
  const quickTopics = [
    {
      label: "Study",
      href: hubSet.has("students") ? "/hubs/students" : "/explore?q=study",
      Icon: GraduationCap,
    },
    {
      label: "Coding",
      href: hubSet.has("coding") ? "/hubs/coding" : "/explore?q=coding",
      Icon: Code,
    },
    {
      label: "Productivity",
      href: hubSet.has("work") ? "/hubs/work" : "/explore?q=productivity",
      Icon: Zap,
    },
    {
      label: "Creative",
      href: "/explore?q=creative",
      Icon: Palette,
    },
  ];

  // Mutable animation & pointer state stored in refs to avoid React re-renders per frame
  const stateRef = useRef({
    width: 0,
    height: 0,
    dpr: 1,
    time: 0,
    lastTimestamp: 0,
    pointerX: -9999,
    pointerY: -9999,
    smoothPointerX: -9999,
    smoothPointerY: -9999,
    pointerActive: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const resizeCanvas = () => {
      const state = stateRef.current;
      const rect = canvas.parentElement
        ? canvas.parentElement.getBoundingClientRect()
        : { width: window.innerWidth, height: window.innerHeight };

      state.dpr = Math.min(window.devicePixelRatio || 1, 2);
      state.width = Math.max(1, rect.width || window.innerWidth);
      state.height = Math.max(1, rect.height || window.innerHeight);

      canvas.width = Math.floor(state.width * state.dpr);
      canvas.height = Math.floor(state.height * state.dpr);
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    };

    const updatePointer = (clientX: number, clientY: number) => {
      const state = stateRef.current;
      const rect = canvas.getBoundingClientRect();
      state.pointerX = clientX - rect.left;
      state.pointerY = clientY - rect.top;
      if (!state.pointerActive) {
        state.smoothPointerX = state.pointerX;
        state.smoothPointerY = state.pointerY;
        state.pointerActive = true;
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      updatePointer(e.clientX, e.clientY);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches && e.touches.length > 0) {
        updatePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const handleMouseLeave = () => {
      stateRef.current.pointerActive = false;
    };

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    const onResize = () => {
      resizeCanvas();
      if (reducedMotion) render();
    };
    const resizeObserver = new ResizeObserver(onResize);
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);
    window.addEventListener("resize", onResize);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("mouseleave", handleMouseLeave);

    resizeCanvas();

    // Layout in "design units": 1 unit = 1px on the 1672px-wide design. The
    // contour centre sits at 71.3% of the width and 390 units below the top.
    const getContourLayout = (w: number, h: number) => {
      const u = Math.min(1.15, Math.max(0.6, w / 1672));
      // Same breakpoint as the stylesheet (viewport width, scrollbar included)
      if (window.innerWidth >= 1024) {
        return { cx: w * 0.7129, cy: 390 * u, u };
      }
      const mu = Math.min(0.95, Math.max(0.5, w / 560));
      return { cx: w * 0.5, cy: Math.min(h * 0.3, 330 * mu), u: mu };
    };

    /**
     * Distance field: circular rings with one broad inward "speech bubble"
     * indentation toward the lower left, measured in design units.
     */
    const getFieldDistance = (dx: number, dy: number, u: number, t: number) => {
      const r = Math.hypot(dx, dy);
      const theta = Math.atan2(dy, dx);
      let dTheta = theta - (2.09 + 0.22 * Math.sin(t * 0.5));
      while (dTheta > Math.PI) dTheta -= Math.PI * 2;
      while (dTheta < -Math.PI) dTheta += Math.PI * 2;
      const indent = 46 * u * Math.exp(-Math.pow(dTheta / 1.3, 4));
      // Lobes that keep rotating around the centre, so the map turns as it breathes
      const lobes =
        11 * u * Math.sin(theta * 3 - t * 0.7) +
        8 * u * Math.cos(theta * 2 + t * 0.5 + 0.55);
      return r + indent - lobes;
    };

    // Ring bumps in design units: centre, half width, peak dot radius
    const RINGS = [
      { c: 139, hw: 26, peak: 5.1 },
      { c: 205, hw: 20, peak: 4.2 },
      { c: 272, hw: 24, peak: 3.7 },
      { c: 330, hw: 16, peak: 3.0 },
    ];

    /** Returns [dotRadius, alpha] in design units for a grid point. */
    const evaluateDot = (
      px: number,
      py: number,
      cx: number,
      cy: number,
      u: number,
      t: number,
    ): [number, number] => {
      const state = stateRef.current;
      let dx = px - cx;
      let dy = py - cy;

      let cursorShift = 0;
      if (state.pointerActive) {
        const dxp = px - state.smoothPointerX;
        const dyp = py - state.smoothPointerY;
        const distP = Math.hypot(dxp, dyp);
        const influence = 240 * u;
        if (distP < influence) {
          const falloff = Math.pow(1 - distP / influence, 2);
          const push = falloff * (14 + 8 * Math.sin(distP * 0.1 - t * 8)) * u;
          dx -= (dxp / (distP + 1)) * push;
          dy -= (dyp / (distP + 1)) * push;
          cursorShift = Math.sin(distP * 0.14 - t * 9.5) * falloff * 10;
        }
      }

      const base = getFieldDistance(dx, dy, u, t) / u;
      // Continuous outward ripple travelling from the centre across the rings
      const ripple = 5 * Math.sin(base * 0.05 - t * 2.4) * Math.min(1, base / 140);
      const d = base + cursorShift + ripple;

      if (d < 108) return [0, 0];

      // Gentle breathing so the surface feels alive without moving the layout
      const breathe = 3.5 * Math.sin(t * 1.6);
      let radius = 1.35;
      for (let i = 0; i < RINGS.length; i++) {
        const ring = RINGS[i];
        const dist = Math.abs(d - ring.c - breathe * (0.4 + i * 0.25));
        if (dist < ring.hw) {
          const profile = Math.pow(Math.cos((dist / ring.hw) * Math.PI * 0.5), 1.4);
          radius = Math.max(radius, 1.35 + (ring.peak - 1.35) * profile);
        }
      }
      if (d < 120) radius *= (d - 108) / 12;

      // Beyond the outer ring the dots relax into the faint page grid
      let alpha = 1;
      if (d > 345) {
        const k = Math.min(1, (d - 345) / 260);
        radius = radius + (0.7 - radius) * k;
        alpha = 1 - 0.84 * k;
      }
      return [radius, alpha];
    };

    const render = () => {
      const state = stateRef.current;
      const { width: w, height: h, time: t } = state;
      if (w <= 0 || h <= 0) return;

      const colours = (coloursRef.current ??= readMapColours());
      ctx.globalAlpha = 1;
      ctx.fillStyle = colours.field;
      ctx.fillRect(0, 0, w, h);

      const { cx, cy, u } = getContourLayout(w, h);
      const spacing = 11.3 * u;

      const startCol = Math.floor(-cx / spacing) - 1;
      const endCol = Math.ceil((w - cx) / spacing) + 1;
      const startRow = Math.floor(-cy / spacing) - 1;
      const endRow = Math.ceil((h - cy) / spacing) + 1;

      // Dots are bucketed by opacity so each bucket is one filled path
      const buckets = new Map<number, Path2D>();
      for (let r = startRow; r <= endRow; r++) {
        const py = cy + r * spacing;
        for (let c = startCol; c <= endCol; c++) {
          const px = cx + c * spacing;
          const [radius, alpha] = evaluateDot(px, py, cx, cy, u, t);
          if (radius <= 0.1) continue;
          const key = Math.round(alpha * 12);
          let path = buckets.get(key);
          if (!path) {
            path = new Path2D();
            buckets.set(key, path);
          }
          const rr = radius * u;
          path.moveTo(px + rr, py);
          path.arc(px, py, rr, 0, Math.PI * 2);
        }
      }
      buckets.forEach((path, key) => {
        ctx.fillStyle = colours.dots;
        ctx.globalAlpha = Math.max(0.16, key / 12);
        ctx.fill(path);
        ctx.globalAlpha = 1;
      });

      // Subtle cartographic reticle around active cursor
      if (state.pointerActive) {
        ctx.save();
        ctx.strokeStyle = colours.dots;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(state.smoothPointerX, state.smoothPointerY, 16, 0, Math.PI * 2);
        ctx.moveTo(state.smoothPointerX - 24, state.smoothPointerY);
        ctx.lineTo(state.smoothPointerX - 10, state.smoothPointerY);
        ctx.moveTo(state.smoothPointerX + 10, state.smoothPointerY);
        ctx.lineTo(state.smoothPointerX + 24, state.smoothPointerY);
        ctx.moveTo(state.smoothPointerX, state.smoothPointerY - 24);
        ctx.lineTo(state.smoothPointerX, state.smoothPointerY - 10);
        ctx.moveTo(state.smoothPointerX, state.smoothPointerY + 10);
        ctx.lineTo(state.smoothPointerX, state.smoothPointerY + 24);
        ctx.stroke();
        ctx.restore();
      }
    };

    let animationFrameId = 0;

    const animate = (timestamp: number) => {
      const state = stateRef.current;
      if (state.lastTimestamp && timestamp - state.lastTimestamp < 33) {
        animationFrameId = requestAnimationFrame(animate);
        return;
      }
      if (!state.lastTimestamp) state.lastTimestamp = timestamp;
      const dt = Math.min((timestamp - state.lastTimestamp) / 1000, 0.05);
      state.lastTimestamp = timestamp;

      state.time += dt;

      if (state.pointerActive) {
        state.smoothPointerX +=
          (state.pointerX - state.smoothPointerX) * Math.min(1, dt * 8);
        state.smoothPointerY +=
          (state.pointerY - state.smoothPointerY) * Math.min(1, dt * 8);
      }

      render();
      animationFrameId = requestAnimationFrame(animate);
    };

    // Follow the setting live: stop and draw one still frame when motion is
    // switched off, and start animating again when it is switched back on.
    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      cancelAnimationFrame(animationFrameId);
      if (reducedMotion) {
        render();
      } else {
        stateRef.current.lastTimestamp = 0;
        animationFrameId = requestAnimationFrame(animate);
      }
    };
    motionQuery.addEventListener("change", onMotionChange);
    repaintStillRef.current = () => {
      if (reducedMotion) render();
    };

    if (reducedMotion) {
      render();
    } else {
      animationFrameId = requestAnimationFrame(animate);
    }

    return () => {
      repaintStillRef.current = null;
      motionQuery.removeEventListener("change", onMotionChange);
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, []);

  return (
    <section id="surface" className="hero" aria-labelledby="hero-title">
      <div className="hero-canvas-layer">
        <canvas ref={canvasRef} aria-hidden="true" />
      </div>

      <div className="hero-mist" aria-hidden="true" />
      <div className="hero-panel" aria-hidden="true" />

      {/* Hairline orbit, node dot and sparkle drawn in design coordinates */}
      <svg
        className="hero-orbit"
        viewBox="0 0 1672 844"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="hero-arc-top" x1="520" y1="65" x2="95" y2="470" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset="0.18" stopColor="currentColor" stopOpacity="0.3" />
            <stop offset="0.8" stopColor="currentColor" stopOpacity="0.3" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hero-arc-bottom" x1="400" y1="720" x2="840" y2="583" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset="0.3" stopColor="currentColor" stopOpacity="0.32" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.32" />
          </linearGradient>
        </defs>
        <path
          d="M 520 65 C 360 78 190 130 100 215 C 30 285 30 400 80 450 C 100 470 125 480 150 478"
          stroke="url(#hero-arc-top)"
          strokeWidth="1.2"
        />
        <path
          d="M 400 720 C 520 735 640 725 704 684 C 770 640 815 610 840 583"
          stroke="url(#hero-arc-bottom)"
          strokeWidth="1.2"
        />
        <circle cx="704" cy="684" r="6" fill="currentColor" />
        <path
          d="M 100.5 643.5 Q 102.5 653.3 112.5 656.3 Q 102.5 659.3 100.5 669.3 Q 98.5 659.3 88.5 656.3 Q 98.5 653.3 100.5 643.5 Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <g stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <path d="M 757.5 164.9 L 747.5 191.8" />
          <path d="M 780 179.3 L 757.5 198" />
          <path d="M 786.9 202.1 L 762.5 208" />
        </g>
      </svg>

      <div className="hero-copy">
        <div className="hero-eyebrow-row">
          <span className="hero-eyebrow">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M8 1.2Q8.6 7.4 14.8 8Q8.6 8.6 8 14.8Q7.4 8.6 1.2 8Q7.4 7.4 8 1.2Z"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            </svg>
            <span>Explore</span>
            <i aria-hidden="true">·</i>
            <span>Adapt</span>
            <i aria-hidden="true">·</i>
            <span>Make it yours</span>
          </span>
          <span className="hero-eyebrow-rule" aria-hidden="true" />
        </div>

        <h1 id="hero-title" className="hero-title">
          {BRAND.sloganLead}{" "}
          <span className="hero-title-serif font-serif-editorial">
            {BRAND.sloganEnd}
          </span>
        </h1>

        <p className="hero-lede">
          Explore useful prompts for study, work and everyday life.<br className="hero-lede-break" /> See what
          each one can produce before you use it.
        </p>

        <form action="/explore" className="hero-search">
          <Search aria-hidden="true" />
          <input
            name="q"
            aria-label="Search prompts"
            placeholder="What are you trying to do?"
          />
          <button type="submit" aria-label="Search">
            <ArrowRight aria-hidden="true" />
          </button>
        </form>

        <div className="hero-topic-row" role="group" aria-label="Quick topic filters">
          {quickTopics.map(({ label, href, Icon }) => (
            <Link key={label} href={href} className="hero-topic-pill">
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </div>

        <div className="hero-actions">
          <Link href="/explore" className="hero-primary-cta">
            Explore prompts <ArrowRight aria-hidden="true" />
          </Link>
          <a href="#how-it-works" className="hero-secondary-link">
            <span className="hero-play-circle" aria-hidden="true">
              <Play fill="currentColor" />
            </span>
            <span>Watch how it works</span>
          </a>
        </div>
      </div>
    </section>
  );
}
