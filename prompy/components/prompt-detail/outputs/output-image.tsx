"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";

/**
 * An output image from an https URL the server already checked. Creator
 * images live on other hosts, so next/image's allow-list does not fit; a
 * plain img with no referrer is used, with a fallback if it fails to load.
 */
export function OutputImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="output-placeholder">
        <ImageOff size={28} aria-hidden="true" />
        <span>The output image could not be loaded.</span>
      </div>
    );
  }
  return (
    <img
      className="output-image"
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
