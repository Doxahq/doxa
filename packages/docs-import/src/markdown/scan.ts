/** A part of a page: prose, or code that no converter may touch. */
export interface SourceSpan {
  code: boolean;
  text: string;
}

const FENCE = /^[ \t]*(?:(?:[>*+-]|\d{1,9}[.)])[ \t]+)*(`{3,}|~{3,})(.*)$/;

/** Splits Markdown into prose and fenced code. The parts join to the same text. */
export function splitFences(source: string): SourceSpan[] {
  if (!source.includes("```") && !source.includes("~~~")) return [{ code: false, text: source }];
  const spans: SourceSpan[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  const flush = (code: boolean) => {
    if (current.length > 0) spans.push({ code, text: current.join("") });
    current = [];
  };
  for (const line of source.split(/(?<=\n)/)) {
    const match = FENCE.exec(line.replace(/\n$/, ""));
    if (fence === null) {
      if (match && !(match[1]![0] === "`" && match[2]!.includes("`"))) {
        flush(false);
        fence = match[1]!;
      }
      current.push(line);
    } else {
      current.push(line);
      if (match && match[1]![0] === fence[0] && match[1]!.length >= fence.length && !match[2]!.trim()) {
        fence = null;
        flush(true);
      }
    }
  }
  flush(fence !== null);
  return spans;
}

/** Applies a change to the prose of a page. Fenced and inline code stay as they are. */
export function mapProse(source: string, change: (prose: string) => string): string {
  return splitFences(source)
    .map((span) => (span.code ? span.text : splitInlineCode(span.text).map((part) => (part.code ? part.text : change(part.text))).join("")))
    .join("");
}

/** Splits prose into text and `inline code`. A run without its closing run is text. */
export function splitInlineCode(prose: string): SourceSpan[] {
  if (!prose.includes("`")) return [{ code: false, text: prose }];
  const spans: SourceSpan[] = [];
  const runs = [...prose.matchAll(/`+/g)];
  let position = 0;
  // Where each run length is seen last, so a run without a partner costs nothing.
  const lastOfLength = new Map<number, number>();
  runs.forEach((run) => lastOfLength.set(run[0].length, run.index));
  for (let index = 0; index < runs.length; index += 1) {
    const run = runs[index]!;
    const length = run[0].length;
    if (run.index < position || lastOfLength.get(length)! <= run.index) continue;
    if (prose[run.index - 1] === "\\") continue;
    let close = index + 1;
    while (runs[close]![0].length !== length) close += 1;
    const end = runs[close]!.index + length;
    // Inline code does not cross a blank line.
    if (/\n[ \t]*\n/.test(prose.slice(run.index, end))) continue;
    if (run.index > position) spans.push({ code: false, text: prose.slice(position, run.index) });
    spans.push({ code: true, text: prose.slice(run.index, end) });
    position = end;
    index = close;
  }
  if (position < prose.length) spans.push({ code: false, text: prose.slice(position) });
  return spans;
}
