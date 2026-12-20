"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Radar, Search } from "lucide-react";
import { useTheme } from "@/components/providers/theme-provider";
import { cn } from "@/lib/utils";

type MapColours = { field: string; dots: string };

/** The map is drawn in the theme's own paper and ink (styles/theme.css). */
function readMapColours(): MapColours {
  const css = getComputedStyle(document.documentElement);
  return {
    field: css.getPropertyValue("--paper").trim(),
    dots: css.getPropertyValue("--ink").trim(),
  };
}

/**
 * TOPOGRAPHIC CONTOUR SURFACE — EDITORIAL LANDING ENGINE
 * A responsive single-file React component featuring a real-time
 * halftone topographic contour canvas with outward radial wave propagation,
 * vertical edge dot attenuation, and interactive cursor ripple distortion.
 */

export default function TerrainContour() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [elevation, setElevation] = useState(240);
  const { theme } = useTheme();
  const coloursRef = useRef<MapColours | null>(null);

  // Re-read the colours whenever the theme changes; the next frame uses them.
  useEffect(() => {
    coloursRef.current = readMapColours();
  }, [theme]);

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
    seismicBoost: 0,
    lastReportedElev: 240,
  });

  // Trigger a temporary seismic wave pulse
  const handleTriggerPulse = () => {
    stateRef.current.seismicBoost = 1.0;
  };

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

    const resizeObserver = new ResizeObserver(resizeCanvas);
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);
    window.addEventListener("resize", resizeCanvas);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("mouseleave", handleMouseLeave);

    resizeCanvas();

    // Compute responsive center & scale so the contour surface balances with editorial typography
    const getContourLayout = (w: number, h: number) => {
      if (w >= 1024) {
        return {
          cx: w * 0.65,
          cy: h * 0.49,
          scale: Math.min(w * 0.34, h * 0.44),
        };
      } else if (w >= 768) {
        return {
          cx: w * 0.68,
          cy: h * 0.48,
          scale: Math.min(w * 0.32, h * 0.4),
        };
      } else {
        return {
          cx: w * 0.5,
          cy: h * 0.35,
          scale: Math.min(w * 0.44, h * 0.28),
        };
      }
    };

    /**
     * Computes organically distorted radial distance forming terraced terrain indentations
     * paired with continuous outward radial wave propagation.
     */
    const getOrganicContourRadius = (
      nx: number,
      ny: number,
      t: number,
      boost: number,
    ) => {
      const rx = nx * 1.04;
      const ry = ny * 0.96;

      const r = Math.hypot(rx, ry);
      const theta = Math.atan2(ry, rx);

      // Characteristic valley indentation on the bottom-left quadrant (~132 deg / 2.31 rad)
      let dTheta = theta - 2.31;
      while (dTheta > Math.PI) dTheta -= Math.PI * 2;
      while (dTheta < -Math.PI) dTheta += Math.PI * 2;

      const indent = 0.165 * Math.exp(-Math.pow(dTheta / 0.44, 2));
      const upperLobe =
        0.045 * Math.cos(theta * 2.0 + 0.55 + Math.sin(t * 0.8) * 0.12);
      const sideWave = 0.025 * Math.sin(theta * 3.0 - 0.4 - t * 0.6);

      // Outward radial wave propagating smoothly from center toward outer boundary
      const amp = 0.022 + boost * 0.03;
      const outwardRipple =
        amp * Math.sin(r * 14.0 - t * 2.8) * Math.min(1, r * 2.5);

      return r + indent - upperLobe - sideWave - outwardRipple;
    };

    /**
     * Evaluates halftone dot density at each grid coordinate (px, py),
     * generating 4 layered elevation contour rings separated by clean gaps.
     */
    const evaluateUnifiedField = (
      px: number,
      py: number,
      cx: number,
      cy: number,
      scale: number,
      t: number,
    ) => {
      const state = stateRef.current;
      let nx = (px - cx) / scale;
      let ny = (py - cy) / scale;

      // Cursor interaction: creates concentric ripple waves when approaching the contour
      let cursorWaveOffset = 0;
      if (state.pointerActive) {
        const dxp = px - state.smoothPointerX;
        const dyp = py - state.smoothPointerY;
        const distP = Math.hypot(dxp, dyp);
        const influenceRadius = scale * 0.72;
        if (distP < influenceRadius) {
          const falloff = Math.pow(1 - distP / influenceRadius, 2);
          const ripple = Math.sin(distP * 0.14 - t * 9.5) * falloff;
          cursorWaveOffset = ripple * 0.048;

          const radialPush =
            falloff * (0.045 + 0.025 * Math.sin(distP * 0.1 - t * 8.0));
          nx -= (dxp / (distP + 1)) * radialPush;
          ny -= (dyp / (distP + 1)) * radialPush;
        }
      }

      const d =
        getOrganicContourRadius(nx, ny, t, state.seismicBoost) +
        cursorWaveOffset;

      // 1. Clean central summit basin without dots
      const innerHoleRadius =
        0.255 + (0.012 + state.seismicBoost * 0.016) * Math.sin(t * 2.8);
      if (d < innerHoleRadius) {
        return -1.0;
      }

      // 2. Four terraced contour elevation rings with clear spacing gaps
      const ringSpecs = [
        { center: 0.345, halfWidth: 0.068, peak: 1.0 },
        { center: 0.515, halfWidth: 0.062, peak: 0.84 },
        { center: 0.68, halfWidth: 0.056, peak: 0.66 },
        { center: 0.845, halfWidth: 0.052, peak: 0.48 },
      ];

      let maxRingVal = 0;
      const waveAmp = 0.016 + state.seismicBoost * 0.024;

      for (let i = 0; i < ringSpecs.length; i++) {
        const ring = ringSpecs[i];
        const phaseShift = waveAmp * Math.sin(t * 2.8 - i * 1.15);
        const dynamicCenter = ring.center + phaseShift;
        const dynamicHalfWidth =
          ring.halfWidth * (1 + 0.08 * Math.sin(t * 2.8 - i * 1.15));

        const distFromRing = Math.abs(d - dynamicCenter);
        if (distFromRing < dynamicHalfWidth) {
          const norm = distFromRing / dynamicHalfWidth;
          const profile = Math.pow(Math.cos(norm * Math.PI * 0.5), 1.35);
          const pulsePeak =
            ring.peak * (0.92 + 0.08 * Math.sin(t * 2.8 - i * 1.15));
          maxRingVal = Math.max(maxRingVal, pulsePeak * profile);
        }
      }

      // 3. Subtle outer lowland halo
      if (d >= 0.88 && d < 1.24) {
        const outerWave = 0.5 + 0.5 * Math.sin(d * 18.0 - t * 2.8);
        const haloFade =
          (0.08 + 0.08 * outerWave) * Math.exp(-Math.pow((d - 0.88) / 0.16, 2));
        maxRingVal = Math.max(maxRingVal, haloFade);
      }

      return Math.max(0, Math.min(1, maxRingVal));
    };

    const render = () => {
      const state = stateRef.current;
      const { width: w, height: h, time: t } = state;
      if (w <= 0 || h <= 0) return;

      const colours = (coloursRef.current ??= readMapColours());
      ctx.fillStyle = colours.field;
      ctx.fillRect(0, 0, w, h);

      const { cx, cy, scale } = getContourLayout(w, h);
      const spacing = Math.max(5.5, scale / 34);

      const minRadius = Math.max(0.55, spacing * 0.075);
      const maxRadius = spacing * 0.69;

      // Vertical fade zones (top & bottom) to keep header and footer clean
      const topFadeEnd = h * 0.24;
      const bottomFadeStart = h * 0.76;

      ctx.fillStyle = colours.dots;
      ctx.beginPath();

      const startCol = Math.floor(-cx / spacing) - 1;
      const endCol = Math.ceil((w - cx) / spacing) + 1;
      const startRow = Math.floor(-cy / spacing) - 1;
      const endRow = Math.ceil((h - cy) / spacing) + 1;

      for (let r = startRow; r <= endRow; r++) {
        const py = cy + r * spacing;

        // Smoothstep vertical attenuation at top and bottom margins
        let verticalFade = 1.0;
        if (py < topFadeEnd) {
          const normY = Math.max(0, Math.min(1, py / topFadeEnd));
          verticalFade = normY * normY * (3 - 2 * normY);
        } else if (py > bottomFadeStart) {
          const normY = Math.max(
            0,
            Math.min(1, (h - py) / (h - bottomFadeStart)),
          );
          verticalFade = normY * normY * (3 - 2 * normY);
        }

        if (verticalFade <= 0.01) continue;

        for (let c = startCol; c <= endCol; c++) {
          const px = cx + c * spacing;
          const val = evaluateUnifiedField(px, py, cx, cy, scale, t);

          if (val < 0) continue;

          const baseRadius =
            minRadius + Math.pow(val, 1.12) * (maxRadius - minRadius);
          const radius = baseRadius * verticalFade;

          if (radius > 0.15) {
            ctx.moveTo(px + radius, py);
            ctx.arc(px, py, radius, 0, Math.PI * 2);
          }
        }
      }

      ctx.fill();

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

      if (state.seismicBoost > 0.001) {
        state.seismicBoost *= Math.pow(0.25, dt);
      } else {
        state.seismicBoost = 0;
      }

      if (state.pointerActive) {
        state.smoothPointerX +=
          (state.pointerX - state.smoothPointerX) * Math.min(1, dt * 8);
        state.smoothPointerY +=
          (state.pointerY - state.smoothPointerY) * Math.min(1, dt * 8);

        const { cx, cy, scale } = getContourLayout(state.width, state.height);
        const distNorm =
          Math.hypot(state.smoothPointerX - cx, state.smoothPointerY - cy) /
          scale;
        const nextElev = Math.max(
          15,
          Math.round(400 - Math.min(1.2, distNorm) * 320),
        );
        if (nextElev !== state.lastReportedElev) {
          state.lastReportedElev = nextElev;
          setElevation(nextElev);
        }
      }

      render();
      animationFrameId = requestAnimationFrame(animate);
    };

    animationFrameId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      window.removeEventListener("resize", resizeCanvas);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, []);

  return (
    <div
      id="surface"
      className={cn(
        "relative w-full min-h-[700px] min-h-[calc(100svh-72px)] overflow-hidden bg-paper text-ink",
      )}
    >
      {/* Primary Canvas: Topographic Contour Surface */}
      <div className="contour-canvas-layer absolute inset-0 z-0">
        <canvas
          ref={canvasRef}
          className="block w-full h-full"
          aria-hidden="true"
        />
      </div>

      {/* Architectural Cartographic Frame & Editorial Layout */}
      <div className="relative z-10 flex flex-col justify-between w-full min-h-[700px] min-h-[calc(100svh-72px)] p-4 sm:p-7 md:p-10 pointer-events-none">
        <div className="flex items-center justify-between w-full pb-3.5 sm:pb-4 border-b topo-hairline font-mono-tech text-[10px] sm:text-[11px] tracking-[0.18em] uppercase">
          <span>THE PROMPY ATLAS / FIELD NOTES 001</span>
          <span className="hidden sm:inline">
            A BETTER STARTING POINT FOR EVERY TASK
          </span>
        </div>

        {/* 2. Main Area: Asymmetric Editorial Composition */}
        <div className="grid grid-cols-1 md:grid-cols-12 items-center md:items-end w-full my-auto md:my-0 gap-6">
          {/* Left Column: Editorial Typography & Controls */}
          <div
            id="morphology"
            className="md:col-span-6 lg:col-span-5 flex flex-col justify-between bg-paper/75 md:bg-transparent backdrop-blur-md md:backdrop-blur-none border md:border-0 topo-hairline rounded-2xl p-5 sm:p-6 md:p-0 pointer-events-auto"
          >
            <div className="flex items-center gap-3 mb-3 sm:mb-4">
              <span className="font-mono-tech text-[10px] uppercase tracking-[0.25em] text-ink/60">
                EXPLORE · ADAPT · MAKE IT YOURS
              </span>
              <span className="h-[1px] w-8 bg-ink/25" />
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[64px] font-light tracking-tight leading-[1.03] text-ink max-w-xl">
              Find a prompt for
              <span className="block font-serif-editorial italic font-medium text-5xl sm:text-6xl lg:text-[72px] text-ink mt-1">
                what comes next.
              </span>
            </h1>

            <p className="mt-4 sm:mt-5 text-sm sm:text-base leading-relaxed text-ink/75 max-w-md font-normal">
              Explore useful prompts for study, work and everyday life. See what
              each one can produce before you use it.
            </p>

            <form
              action="/explore"
              className="hero-search pointer-events-auto mt-6 sm:mt-8"
            >
              <Search size={18} aria-hidden="true" />
              <input
                name="q"
                aria-label="Search prompts"
                placeholder="What are you trying to do?"
              />
              <button type="submit" aria-label="Search">
                <ArrowRight size={19} />
              </button>
            </form>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link href="/explore" className="button button-dark">
                Explore prompts <ArrowRight size={16} />
              </Link>
              <button
                type="button"
                onClick={handleTriggerPulse}
                className="group relative inline-flex items-center gap-2 px-3 py-3 rounded-full border topo-hairline bg-paper/80 hover:bg-surface transition-colors text-xs font-mono-tech tracking-wide cursor-pointer"
              >
                <span>Pulse the map</span>
                <Radar
                  className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-0.5"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>
            </div>
            <span className="sr-only">
              Interactive map elevation: {elevation} metres
            </span>
          </div>

          {/* Right Column: Open Breathing Space for the Contour Surface */}
          <div className="hidden md:flex md:col-span-6 lg:col-span-7 flex-col items-end justify-end h-full">
            <div className="bg-paper/80 backdrop-blur-md border topo-hairline rounded-2xl p-4 w-64 pointer-events-auto">
              <div className="flex items-center justify-between mb-2.5 pb-2 border-b topo-hairline">
                <span className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-ink/65">
                  A MAP OF POSSIBILITIES
                </span>
                <span className="font-mono-tech text-[10px] font-bold">
                  08 HUBS
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-ink/30" />
                  <span className="w-2 h-2 rounded-full bg-ink/55" />
                  <span className="w-2.5 h-2.5 rounded-full bg-ink/80" />
                  <span className="w-3 h-3 rounded-full bg-ink" />
                </div>
                <span className="font-mono-tech text-[11px] text-ink/80">
                  ONE STARTING POINT
                </span>
              </div>
            </div>
          </div>
        </div>

        <footer className="flex items-center justify-between w-full pt-3.5 border-t topo-hairline font-mono-tech text-[10px] sm:text-[11px] tracking-[0.18em] uppercase text-ink/65">
          <div className="flex items-center gap-2">
            <span>+</span>
            <span>PROMPY / DISCOVERY INDEX</span>
          </div>
          <div className="hidden sm:block">
            MOVE CURSOR TO EXPLORE THE TERRAIN
          </div>
          <div className="flex items-center gap-2">
            <span>START WITH CURIOSITY</span>
            <span>+</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
