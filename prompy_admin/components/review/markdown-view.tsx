import { parsePreview, type Inline, type PreviewBlock } from "@/lib/review/markdown";

function Runs({ runs }: { runs: Inline[] }) {
  return (
    <>
      {runs.map((run, i) =>
        run.code ? <code key={i}>{run.text}</code> : run.bold ? <strong key={i}>{run.text}</strong> : <span key={i}>{run.text}</span>,
      )}
    </>
  );
}

function Block({ block }: { block: PreviewBlock }) {
  switch (block.type) {
    case "heading":
      return (
        <p className={`rv-heading rv-h${Math.min(block.level, 3)}`}>
          <Runs runs={block.inline} />
        </p>
      );
    case "paragraph":
      return (
        <p className="rv-text">
          <Runs runs={block.inline} />
        </p>
      );
    case "code":
      return <pre className="rv-code">{block.text}</pre>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag className={block.items.some((item) => item.checked !== undefined) ? "rv-list rv-checks" : "rv-list"}>
          {block.items.map((item, i) => (
            <li key={i}>
              {item.checked !== undefined ? (
                <>
                  <span className={item.checked ? "rv-box is-checked" : "rv-box"} aria-hidden="true" />
                  <span className="sr-only">{item.checked ? "Done: " : "Not done: "}</span>
                </>
              ) : null}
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
        <table className="rv-table">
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

/** Markdown-style text as elements: headings, lists, checklists, tables, code, bold. Never HTML; links, images and tags stay literal text. */
export function MarkdownView({ text, muted = false }: { text: string; muted?: boolean }) {
  return (
    <div className={muted ? "rv-md rv-muted" : "rv-md"}>
      {parsePreview(text).map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
