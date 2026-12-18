import {
  parsePreview,
  type Inline,
  type PreviewBlock,
} from "@/lib/discovery/output-preview";

function Runs({ runs }: { runs: Inline[] }) {
  return (
    <>
      {runs.map((run, i) =>
        run.code ? (
          <code key={i}>{run.text}</code>
        ) : run.bold ? (
          <strong key={i}>{run.text}</strong>
        ) : (
          <span key={i}>{run.text}</span>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: PreviewBlock }) {
  switch (block.type) {
    case "heading":
      return (
        <p className={`co-heading co-h${Math.min(block.level, 3)}`}>
          <Runs runs={block.inline} />
        </p>
      );
    case "paragraph":
      return (
        <p className="co-text">
          <Runs runs={block.inline} />
        </p>
      );
    case "code":
      return <pre className="co-code">{block.text}</pre>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag className={block.items.some((i) => i.checked !== undefined) ? "co-list co-checks" : "co-list"}>
          {block.items.map((item, i) => (
            <li key={i}>
              {item.checked !== undefined && (
                <>
                  <span className={item.checked ? "co-box is-checked" : "co-box"} aria-hidden="true" />
                  <span className="sr-only">{item.checked ? "Done: " : "Not done: "}</span>
                </>
              )}
              <span>
                <Runs runs={item.inline} />
              </span>
            </li>
          ))}
        </Tag>
      );
    }
    case "table":
      return (
        <table className="co-table">
          <thead>
            <tr>
              {block.head.map((cell, i) => (
                <th key={i}>
                  <Runs runs={cell} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>
                    <Runs runs={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

/**
 * Renders markdown-style text (headings, lists, checklists, tables, code, bold)
 * as elements. Never HTML: links, images and tags stay literal text. Used for
 * card previews and for the saved example output and sample input.
 */
export function MarkdownView({ text, className = "" }: { text: string; className?: string }) {
  const blocks = parsePreview(text);
  return (
    <div className={`co-body ${className}`}>
      {blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
