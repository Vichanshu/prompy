import { MarkdownView } from "@/components/markdown-view";
import { OutputImage } from "./output-image";
import type { OutputProps } from "./types";

export function TextOutput({ example }: OutputProps) {
  return (
    <>
      {example.imageUrl && <OutputImage src={example.imageUrl} alt="Image of the example output" />}
      {example.output.trim() && (
        <div className="example-text example-rich">
          <MarkdownView text={example.output} className="md-view" />
        </div>
      )}
    </>
  );
}
