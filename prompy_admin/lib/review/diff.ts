/**
 * A line diff for comparing a submitted update with the live version. Text
 * only: the result is rendered as plain text, never as HTML. It is capped so a
 * huge body cannot freeze the server; past the cap the page says so instead.
 */
export type DiffLine = { kind: "same" | "add" | "remove"; text: string };

/** Most lines each side may have before the diff is skipped (the table is lines x lines). */
export const MAX_DIFF_LINES = 2000;

const split = (text: string): string[] => (text === "" ? [] : text.replace(/\r\n?/g, "\n").split("\n"));

/** Returns null when either side is over the cap. */
export function diffLines(before: string, after: string): DiffLine[] | null {
  const a = split(before);
  const b = split(after);
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) return null;

  // Trim the shared start and end first: most updates change a few lines.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  // Longest common subsequence of the middle, as a table of suffix lengths.
  const rows = midA.length + 1;
  const cols = midB.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = midA.length - 1; i >= 0; i--) {
    for (let j = midB.length - 1; j >= 0; j--) {
      table[i * cols + j] =
        midA[i] === midB[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }

  const out: DiffLine[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  let i = 0;
  let j = 0;
  while (i < midA.length && j < midB.length) {
    if (midA[i] === midB[j]) {
      out.push({ kind: "same", text: midA[i] });
      i++;
      j++;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      out.push({ kind: "remove", text: midA[i++] });
    } else {
      out.push({ kind: "add", text: midB[j++] });
    }
  }
  while (i < midA.length) out.push({ kind: "remove", text: midA[i++] });
  while (j < midB.length) out.push({ kind: "add", text: midB[j++] });
  for (let k = endA; k < a.length; k++) out.push({ kind: "same", text: a[k] });
  return out;
}

export type DiffBlock = { kind: "lines"; lines: DiffLine[] } | { kind: "skipped"; count: number };

/** Hides long unchanged stretches, keeping `context` lines around every change. */
export function collapseDiff(lines: DiffLine[], context = 3): DiffBlock[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === "same") return;
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k++) keep[k] = true;
  });
  const blocks: DiffBlock[] = [];
  let skipped = 0;
  let run: DiffLine[] = [];
  const flush = () => {
    if (run.length) blocks.push({ kind: "lines", lines: run });
    run = [];
  };
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped) {
        blocks.push({ kind: "skipped", count: skipped });
        skipped = 0;
      }
      run.push(line);
    } else {
      flush();
      skipped++;
    }
  });
  flush();
  if (skipped) blocks.push({ kind: "skipped", count: skipped });
  return blocks;
}

export const hasChanges = (lines: DiffLine[]): boolean => lines.some((line) => line.kind !== "same");
