import { component, paragraph, strong, type MdNode } from "../markdown/nodes";

/** Words in a fence line that change how the old tool drew the code. They are not a title. */
const FENCE_FLAGS = new Set(["lines", "wrap", "expandable", "twoslash", "inline", "copy", "noheader", "showlinenumbers", "nocopy", "ignore"]);

export interface FenceInfo {
  title?: string;
  /** `{2-3}`: lines to highlight. The Doxa renderer reads it. */
  highlight?: string;
}

/** Reads what follows the language of a fence: `Request title="a.ts" {2-3} icon="js"`. */
function readFenceInfo(meta: string | null | undefined): FenceInfo {
  let rest = (meta ?? "").slice(0, 500);
  const highlight = /(?:^|\s)\{([\d\s,-]{1,100})\}/.exec(rest) ?? /\bhighlight=\{\[?([\d\s,"'-]{1,100})\]?\}/.exec(rest);
  const title = /\b(?:title|filename)=(?:"([^"]*)"|'([^']*)')/.exec(rest);
  rest = rest
    .replace(/[\w-]+=(?:"[^"]*"|'[^']*'|\{[^{}]*(?:\{[^{}]*\})?[^{}]*\}|\S+)/g, " ")
    .replace(/\{[^{}]*\}/g, " ");
  const words = rest.split(/\s+/).filter((word) => word && !FENCE_FLAGS.has(word.toLowerCase()));
  const name = (title?.[1] ?? title?.[2] ?? words.join(" ")).trim();
  const lines = highlight?.[1]?.replace(/["'\s]/g, "");
  return { ...(name ? { title: name } : {}), ...(lines ? { highlight: lines } : {}) };
}

/** A code block. The renderer draws no title, so a title becomes a line above it. */
export function convertCode(node: MdNode, title?: string): MdNode[] {
  const lang = (node.lang ?? "").replace(/[^\w+#.-].*$/, "").toLowerCase();
  if (lang === "mermaid") return [mermaid(node.value ?? "")];
  const info = readFenceInfo(node.meta);
  const name = title ?? info.title;
  const code: MdNode = { type: "code", lang: lang || null, meta: lang && info.highlight ? `{${info.highlight}}` : null, value: node.value ?? "" };
  return name ? [codeTitle(name), code] : [code];
}

/** A code block for a tab or an API example, where the title goes in the tab. */
export function plainCode(node: MdNode): MdNode {
  return convertCode(node).at(-1)!;
}

function codeTitle(name: string): MdNode {
  const isFile = /^[\w@./\\()[\]$ -]*[\w)\]]\.[A-Za-z][\w]{0,9}$/.test(name) && !/\s\w+\s/.test(name);
  return paragraph([isFile ? { type: "inlineCode", value: name } : strong(name)]);
}

/** A diagram. A chart with a header block must keep its first column, so it is written on one line. */
export function mermaid(chart: string): MdNode {
  const value = chart.trim();
  if (/^(?:---|%%\{)/.test(value)) {
    const encoded = value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/\n/g, "&#10;");
    return { type: "html", value: `<Mermaid chart="${encoded}" />` };
  }
  return { type: "html", value: `<Mermaid chart={\`${value.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\`} />` };
}

/** The label of a tab for a code block. */
export function codeLabel(node: MdNode, fallback: string): string {
  return readFenceInfo(node.meta).title ?? LANGUAGE_LABELS[(node.lang ?? "").toLowerCase()] ?? (node.lang || fallback);
}

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  bash: "Bash", sh: "Shell", shell: "Shell", js: "JavaScript", javascript: "JavaScript", ts: "TypeScript",
  typescript: "TypeScript", py: "Python", python: "Python", go: "Go", rust: "Rust", java: "Java", php: "PHP", ruby: "Ruby",
  json: "JSON", yaml: "YAML", yml: "YAML", curl: "cURL", csharp: "C#", swift: "Swift", kotlin: "Kotlin", sql: "SQL",
  html: "HTML", css: "CSS", xml: "XML", toml: "TOML", tsx: "TSX", jsx: "JSX", text: "Text", powershell: "PowerShell",
};

/**
 * Tabs with one body per label. Two tabs with the same value would open
 * together, so the value of the second one gets a number. Its label stays.
 */
export function tabs(items: readonly { label: string; children: MdNode[] }[]): MdNode[] {
  if (items.length === 0) return [];
  const used = new Set<string>();
  const labels = items.map(({ label }, index) => label.replace(/\s+/g, " ").trim() || `Tab ${index + 1}`);
  const values = labels.map((base) => {
    let value = base;
    for (let count = 2; used.has(value); count += 1) value = `${base} (${count})`;
    used.add(value);
    return value;
  });
  // The renderer draws a trigger on its own line best when its label stays in the tag line.
  const triggers = values.map((value, index) => `  <TabsTrigger value="${attribute(value)}">${tagText(labels[index]!)}</TabsTrigger>`);
  return [
    component("Tabs", { defaultValue: values[0] }, [
      { type: "html", value: `<TabsList>\n${triggers.join("\n")}\n</TabsList>` },
      ...items.map((item, index) => component("TabsContent", { value: values[index] }, item.children)),
    ]),
  ];
}

function attribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function tagText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/\{/g, "&#123;")
    .replace(/\}/g, "&#125;")
    .replace(/([\\`*_[\]~])/g, "\\$1")
    .replace(/:\/\//g, ":&#47;/")
    .replace(/@/g, "&#64;");
}
