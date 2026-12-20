import { CopyButton } from "../copy-button";
import { OutputImage } from "./output-image";
import type { OutputProps } from "./types";

export function CodeOutput({ example, copyTarget }: OutputProps) {
  return (
    <>
      {example.imageUrl && <OutputImage src={example.imageUrl} alt="Image of the example output" />}
      <div className="code-output">
        <div className="code-output-bar">
          <span>Code</span>
          <CopyButton text={example.output} label="Copy code" what="Code" target={copyTarget} />
        </div>
        <pre>
          <code>{example.output}</code>
        </pre>
      </div>
    </>
  );
}
