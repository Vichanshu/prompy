"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * Scrollable hub strip without a visible OS scrollbar: pairs soft gradient
 * edge fades with accessible previous/next buttons when the pills overflow.
 */
export function HubScroller({ children }: { children: ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const update = () => {
      const maxScroll = track.scrollWidth - track.clientWidth;
      setCanPrev(track.scrollLeft > 4);
      setCanNext(track.scrollLeft < maxScroll - 4);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(track);
    track.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);

    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const scrollByStep = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({
      left: direction * 240,
      behavior: reduced ? "auto" : "smooth",
    });
  };

  const hasOverflow = canPrev || canNext;
  const trackClass = `hub-chips-track${canPrev ? " fade-left" : ""}${canNext ? " fade-right" : ""}`;

  return (
    <div className="site-shell hub-chips-wrap">
      {hasOverflow && (
        <button
          type="button"
          className="hub-scroll-btn"
          aria-label="Scroll hubs left"
          disabled={!canPrev}
          onClick={() => scrollByStep(-1)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}
      <nav ref={trackRef} className={trackClass} aria-label="Browse by hub">
        {children}
      </nav>
      {hasOverflow && (
        <button
          type="button"
          className="hub-scroll-btn"
          aria-label="Scroll hubs right"
          disabled={!canNext}
          onClick={() => scrollByStep(1)}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
