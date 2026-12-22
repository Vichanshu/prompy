import { formatDateTime } from "@/lib/format";
import { hostOf, resolveOutputKind, safeHttpsUrl, stripCodeFence, type OutputKind } from "@/lib/review/output";
import type { Example } from "@/lib/server/review";
import { FormatToggle } from "./format-toggle";
import { MarkdownView } from "./markdown-view";

const KIND_LABEL: Record<OutputKind, string> = { text: "Text", code: "Code", image: "Image", website: "Website" };

/**
 * A linked image or site. This site's security policy blocks images and frames
 * from other hosts, and a creator's link must not be fetched from a staff
 * session, so the reviewer gets the address and opens it on purpose.
 */
function Linked({ title, url }: { title: string; url: string | null }) {
  if (!url) return <p className="rv-link rv-link-bad">{title}: the saved address is not a safe https link, so it is not shown as a link.</p>;
  return (
    <div className="rv-link">
      <b>{title}</b>
      <span>{hostOf(url)}</span>
      <code>{url}</code>
      <a href={url} target="_blank" rel="noopener noreferrer" className="link-button">
        Open in a new tab
      </a>
    </div>
  );
}

function Formatted({ example, kind, imageUrl, visitUrl }: { example: Example; kind: OutputKind; imageUrl: string | null; visitUrl: string | null }) {
  const output = example.output;
  const hasOutput = output.trim().length > 0;
  return (
    <div className={`rv-output rv-output-${kind}`}>
      {kind === "code" ? (
        <div className="rv-code-card">
          <div className="rv-code-bar">Code</div>
          <pre>
            <code>{stripCodeFence(output)}</code>
          </pre>
        </div>
      ) : null}
      {kind === "text" && hasOutput ? <MarkdownView text={output} /> : null}
      {kind === "image" ? (
        <figure className="rv-figure">
          {example.outputImageUrl ? <Linked title="Output image" url={imageUrl} /> : <p className="rv-link">No image was saved for this example.</p>}
          {hasOutput ? <figcaption>{output}</figcaption> : null}
        </figure>
      ) : null}
      {kind === "website" ? (
        <div className="rv-site">
          <div className="rv-site-bar" aria-hidden="true">
            <span />
            <span />
            <span />
            <em>{visitUrl ? hostOf(visitUrl) : "Website"}</em>
          </div>
          <div className="rv-site-body">
            {example.outputUrl ? <Linked title="Visit output" url={visitUrl} /> : <p className="rv-link">No link was saved for this example.</p>}
            {example.outputImageUrl ? <Linked title="Screenshot" url={imageUrl} /> : null}
          </div>
          {hasOutput ? <MarkdownView text={output} /> : null}
        </div>
      ) : null}
      {kind !== "image" && kind !== "website" && example.outputImageUrl ? <Linked title="Image of the output" url={imageUrl} /> : null}
      {kind !== "website" && example.outputUrl ? <Linked title="Linked page" url={visitUrl} /> : null}
    </div>
  );
}

function Raw({ example }: { example: Example }) {
  return (
    <pre className="prompt-text">
      {example.output || "(no output text)"}
      {example.outputImageUrl ? `\n\nimage: ${example.outputImageUrl}` : ""}
      {example.outputUrl ? `\n\nlink: ${example.outputUrl}` : ""}
    </pre>
  );
}

/** One saved example the way the public page shows it: what went in, then what came out, with a switch to the exact stored text. */
export function ExampleView({ example, hubSlug, index }: { example: Example; hubSlug: string | null; index: number }) {
  const imageUrl = safeHttpsUrl(example.outputImageUrl);
  const visitUrl = safeHttpsUrl(example.outputUrl);
  const { kind, chosen } = resolveOutputKind({ kind: example.outputKind, hubSlug, output: example.output, visitUrl, imageUrl });
  const label = `Example ${index + 1}`;
  const details = [example.sampleInputLabel, example.modelName, example.generatedOn ? `generated ${formatDateTime(example.generatedOn).slice(0, 10)}` : null].filter(Boolean);
  return (
    <article className="rv-example">
      <header className="rv-example-head">
        <div>
          <h3>{label}</h3>
          {details.length ? <p className="muted small">{details.join(" · ")}</p> : null}
        </div>
        <p className="rv-kind-line" title={chosen ? "The creator chose this output kind." : "The creator did not choose an output kind, so it is worked out the way the public page does it."}>
          <span className="rv-kind">{KIND_LABEL[kind]}</span>
          <span className="muted small">{chosen ? "chosen" : "auto-detected"}</span>
        </p>
      </header>
      <div className="rv-pair">
        <section className="rv-panel rv-in" aria-label={`${label}: sample input`}>
          <div className="rv-panel-head">
            <span className="eyebrow">SAMPLE INPUT</span>
          </div>
          <div className="rv-body" role="region" aria-label={`${label} sample input, scrollable`} tabIndex={0}>
            {example.sampleInput ? <MarkdownView text={example.sampleInput} muted /> : <p className="muted small">No sample input was saved.</p>}
          </div>
        </section>
        <section className="rv-panel rv-out" aria-label={`${label}: output produced`}>
          <FormatToggle
            label={`${label} output`}
            title="OUTPUT PRODUCED"
            scrollable
            formatted={<Formatted example={example} kind={kind} imageUrl={imageUrl} visitUrl={visitUrl} />}
            raw={<Raw example={example} />}
          />
        </section>
      </div>
    </article>
  );
}
