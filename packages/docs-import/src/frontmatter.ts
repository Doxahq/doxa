import { parse as parseYaml } from "yaml";

import { isRecord } from "./text";

export interface SourceDocument {
  data: Record<string, unknown>;
  body: string;
}

/** Splits a page into its frontmatter and its text. Broken YAML gives the lines that can be read. */
export function readSourceDocument(source: string): SourceDocument {
  const text = source.replace(/^\s*(?=---)/, "");
  const opening = /^---[ \t]*\n/.exec(text);
  if (!opening) return { data: {}, body: source };
  const closing = /(?:^|\n)(?:---|\.\.\.)[ \t]*(?:\n|$)/g;
  closing.lastIndex = opening[0].length - 1;
  const end = closing.exec(text);
  if (!end) return { data: {}, body: source };
  const yaml = text.slice(opening[0].length, end.index);
  // Two rules around prose are not frontmatter.
  if (yaml.trim() && !/^\s*(?:#.*\n\s*)*["']?[\w:.-]+["']?\s*:/.test(yaml)) return { data: {}, body: source };
  return { data: readYamlRecord(yaml), body: text.slice(end.index + end[0].length) };
}

export function readYamlRecord(yaml: string): Record<string, unknown> {
  try {
    const value: unknown = parseYaml(yaml, { uniqueKeys: false, logLevel: "silent" });
    if (isRecord(value)) return value;
  } catch {
    // The reader below takes the simple lines.
  }
  const data: Record<string, unknown> = {};
  for (const line of yaml.split("\n")) {
    const match = /^([\w:-]{1,60})\s*:\s*(.+)$/.exec(line);
    if (match && match[1] !== "__proto__") data[match[1]!] = match[2]!.trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return data;
}

export interface DoxaFrontmatter {
  title: string;
  description?: string;
  icon?: string;
  keywords?: string[];
  apiMethod?: string;
  apiPath?: string;
  layout?: "wide" | "landing";
}

export function writeFrontmatter(data: DoxaFrontmatter): string {
  const lines = [`title: ${yamlString(data.title)}`];
  if (data.description) lines.push(`description: ${yamlString(data.description)}`);
  if (data.icon) lines.push(`icon: ${data.icon}`);
  if (data.keywords?.length) lines.push("keywords:", ...data.keywords.map((keyword) => `  - ${yamlString(keyword)}`));
  if (data.apiMethod) lines.push(`apiMethod: ${data.apiMethod}`);
  if (data.apiPath) lines.push(`apiPath: ${yamlString(data.apiPath)}`);
  if (data.layout) lines.push(`layout: ${data.layout}`);
  return `---\n${lines.join("\n")}\n---\n`;
}

/**
 * One line of YAML that also the renderer's small reader understands: it only
 * takes the quotes off, so the value must not need an escape.
 */
function yamlString(value: string): string {
  const text = value.replace(/[\s\u0000-\u001f]+/g, " ").trim();
  if (/^[A-Za-z][\w /.,()+-]*$/.test(text) && !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(text)) return text;
  if (!/["\\]/.test(text)) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return `"${text.replace(/"/g, "”").replace(/\\/g, "/")}"`;
}
