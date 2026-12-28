import type { Code } from "mdast";

import { stringPropOf, textOf, type CompiledElement, type CompiledNode } from "./compiled-tree";

/**
 * Mintlify writes the language as its highlighter names it. Doxa reads the
 * usual names. `text` is what Mintlify fills in for a fence without one.
 */
const LANGUAGES: Readonly<Record<string, string | null>> = { text: null, plaintext: null, shellscript: "bash" };

/** Props of `CodeBlock` that are not part of the fence line. */
const NOT_META = new Set(["language", "filename", "numberOfLines", "className", "style"]);

/**
 * A Mintlify `CodeBlock` as a fence. The code is the text of the `span.line`
 * elements, one line each. Mintlify ends the code with an empty line, which
 * the source did not have.
 */
export function codeFromBlock(element: CompiledElement): Code {
  const code = findCode(element.children);
  const language = stringPropOf(element, "language") ?? (code ? stringPropOf(code, "language") : undefined) ?? languageOfClass(code);
  return { type: "code", lang: doxaLanguage(language), meta: fenceMeta(element), value: code ? codeText(code) : "" };
}

/** A Markdown `pre` outside a `CodeBlock`. */
export function codeFromPre(element: CompiledElement): Code {
  const code = findCode(element.children);
  return { type: "code", lang: doxaLanguage(languageOfClass(code)), meta: null, value: code ? codeText(code) : textOf(element.children) };
}

function doxaLanguage(language: string | undefined): string | null {
  if (!language) return null;
  return Object.hasOwn(LANGUAGES, language) ? (LANGUAGES[language] ?? null) : language;
}

function findCode(nodes: readonly CompiledNode[]): CompiledElement | undefined {
  for (const node of nodes) {
    if (node.type !== "element") continue;
    if (node.kind === "markdown" && node.name === "code") return node;
    const inner = findCode(node.children);
    if (inner) return inner;
  }
  return undefined;
}

function codeText(code: CompiledElement): string {
  const lines = code.children.filter((child): child is CompiledElement => child.type === "element" && /(?:^|\s)line(?:\s|$)/.test(stringPropOf(child, "className") ?? ""));
  if (lines.length === 0) return textOf(code.children).replace(/\n$/, "");
  const texts = lines.map((line) => textOf(line.children));
  if (texts.length > 0 && texts.at(-1) === "") texts.pop();
  return texts.join("\n");
}

function languageOfClass(code: CompiledElement | undefined): string | undefined {
  const name = code ? stringPropOf(code, "className") : undefined;
  return name ? /(?:^|\s)language-([\w+#.-]+)/.exec(name)?.[1] : undefined;
}

/** `HelloWorld.java wrap icon="java"`: the file name, then the other options as the author wrote them. */
function fenceMeta(element: CompiledElement): string | null {
  const parts: string[] = [];
  const filename = stringPropOf(element, "filename")?.trim();
  if (filename) parts.push(filename);
  for (const { key, value } of element.props) {
    if (NOT_META.has(key) || !/^[A-Za-z][\w-]*$/.test(key)) continue;
    if ((value.kind === "boolean" && value.value) || (value.kind === "string" && value.value === "true")) parts.push(key);
    else if (value.kind === "string" && /^\[[\d\s,-]*\]$/.test(value.value)) parts.push(`${key}={${value.value}}`);
    else if (value.kind === "string") parts.push(`${key}="${value.value.replace(/"/g, "'")}"`);
    else if (value.kind === "number") parts.push(`${key}={${value.value}}`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}
