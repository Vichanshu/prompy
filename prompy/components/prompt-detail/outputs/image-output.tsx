import { ImageOff } from "lucide-react";
import { OutputImage } from "./output-image";
import type { OutputProps } from "./types";

export function ImageOutput({ example }: OutputProps) {
  return (
    <figure className="image-output">
      {example.imageUrl ? (
        <OutputImage src={example.imageUrl} alt={example.output.trim() || "Generated output image"} />
      ) : (
        <div className="output-placeholder">
          <ImageOff size={28} aria-hidden="true" />
          <span>No image was saved for this example.</span>
        </div>
      )}
      {example.output.trim() && <figcaption>{example.output}</figcaption>}
    </figure>
  );
}
