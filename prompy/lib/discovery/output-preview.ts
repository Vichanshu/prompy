/**
 * Card previews of a saved text example. Pure functions, no database: the
 * listing query selects the example's public output, `clipExcerpt` shortens it
 * for the card, and `parsePreview` turns the markdown a creator pasted into a
 * small list of blocks the card renders as elements (never as HTML).
 */

/** Characters of an example output a card carries. Enough to fill the preview. */
export const PREVIEW_MAX_CHARS = 700;

/**
 * The start of `output`, cut at a line boundary so the card never shows half
 * a word. Returns null when there is nothing to show.
 */
export function clipExcerpt(output: string | null | undefined, max = PREVIEW_MAX_CHARS): string | null {
  const text = (output ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastBreak = cut.lastIndexOf("\n");
  // Keep at least half the budget so a very long first line is still shown.
  const clipped = lastBreak > max / 2 ? cut.slice(0, lastBreak) : cut;
  return clipped.trimEnd();
}

/** Bold and inline-code runs inside one line. Everything else is plain text. */
export type Inline = { text: string; bold?: boolean; code?: boolean };

export type PreviewBlock =
  | { type: "heading"; level: number; inline: Inline[] }
  | { type: "paragraph"; inline: Inline[] }
  | { type: "list"; ordered: boolean; items: { inline: Inline[]; checked?: boolean }[] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "code"; text: string };

/** `**bold**` and `` `code` `` only. Links, images and HTML stay literal text. */
export function parseInline(line: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
  let last = 0;
  for (const match of line.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push({ text: line.slice(last, at) });
    const token = match[0];
    out.push(
      token.startsWith("**")
        ? { text: token.slice(2, -2), bold: true }
        : { text: token.slice(1, -1), code: true },
    );
    last = at + token.length;
  }
  if (last < line.length) out.push({ text: line.slice(last) });
  return out;
}

// Plain string checks, not whitespace-heavy regexes: a long run of spaces must
// not make parsing slow.
const isTableRow = (line: string) => line.includes("|") && line.replace(/\|/g, "").trim().length > 0;
const isTableDivider = (line: string) => {
  const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
};
const splitRow = (line: string) =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());

const BULLET = /^\s{0,3}[-*•]\s+(.*)$/;
const NUMBERED = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/;
const CHECK = /^\[( |x|X|✓|✔)\]\s*(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/;

/** Markdown subset to blocks: headings, lists, checklists, tables, code, paragraphs. */
export function parsePreview(excerpt: string): PreviewBlock[] {
  const lines = excerpt.replace(/\r\n?/g, "\n").split("\n");
  const blocks: PreviewBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const opening = /^\s*(`{3,})/.exec(line);
    if (opening) {
      const code: string[] = [];
      const fence = opening[1].length;
      i++;
      // A fence closes only on a line of backticks at least as long as the opening one, so a shorter
      // fence inside a longer one is code. A cut-off excerpt may never close it; that is fine.
      while (i < lines.length && !(/^`{3,}$/.test(lines[i].trim()) && lines[i].trim().length >= fence)) code.push(lines[i++]);
      i++;
      blocks.push({ type: "code", text: code.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        inline: parseInline(heading[2].replace(/\s#+\s*$/, "")),
      });
      i++;
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const head = splitRow(line).map(parseInline);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim() && isTableRow(lines[i])) {
        rows.push(splitRow(lines[i]).map(parseInline));
        i++;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      const ordered = NUMBERED.test(line);
      const items: { inline: Inline[]; checked?: boolean }[] = [];
      while (i < lines.length) {
        const m = (ordered ? NUMBERED : BULLET).exec(lines[i]);
        if (!m) break;
        const check = CHECK.exec(m[1]);
        items.push(
          check
            ? { inline: parseInline(check[2]), checked: check[1] !== " " }
            : { inline: parseInline(m[1]) },
        );
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    // A bare "[ ] task" or "[x] task" line is a checklist even without a bullet.
    if (CHECK.test(line.trim())) {
      const items: { inline: Inline[]; checked?: boolean }[] = [];
      while (i < lines.length) {
        const m = CHECK.exec(lines[i].trim());
        if (!m) break;
        items.push({ inline: parseInline(m[2]), checked: m[1] !== " " });
        i++;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }
    // Paragraph: consecutive plain lines, each kept on its own line.
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trimStart().startsWith("```") &&
      !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !NUMBERED.test(lines[i]) &&
      !CHECK.test(lines[i].trim()) &&
      !(isTableRow(lines[i]) && i + 1 < lines.length && isTableDivider(lines[i + 1]))
    ) {
      para.push(lines[i].trim());
      i++;
    }
    if (para.length) blocks.push({ type: "paragraph", inline: parseInline(para.join("\n")) });
  }
  return blocks;
}
