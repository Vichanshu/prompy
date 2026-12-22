import { ImageResponse } from "next/og";

/** The picture shown when a Prompy link is shared. Brand text only, no user content. */
export const alt = "Prompy, prompts for real life";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 96, background: "#f3f1ea", color: "#1f241c" }}>
        <div style={{ fontSize: 140, fontWeight: 700 }}>Prompy.</div>
        <div style={{ fontSize: 48 }}>Prompts for real life: study, work and everything else.</div>
      </div>
    ),
    size,
  );
}
