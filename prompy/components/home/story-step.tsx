"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

/**
 * One step of the story. Its drawing "inks in" the first time it scrolls into
 * view. Until the page has hydrated nothing is hidden, so the art is never
 * lost without JavaScript.
 */
export function StoryStep({
  children,
  index = 0,
  last = false,
}: {
  children: React.ReactNode;
  index?: number;
  last?: boolean;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const [armed, setArmed] = useState(false);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setInView(true);
      return;
    }
    setArmed(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const state = [armed ? "is-armed" : "", inView ? "is-in" : ""].join(" ");
  return (
    <li ref={ref} className={`story-step story-step-${index + 1} ${state}`}>
      {children}
      {!last && (
        <span className="story-link" aria-hidden="true">
          <ArrowRight size={15} />
        </span>
      )}
    </li>
  );
}
