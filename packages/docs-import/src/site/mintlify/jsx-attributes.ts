import type { MdxJsxAttribute } from "mdast-util-mdx";

import type { CompiledElement, CompiledEntry, CompiledValue } from "./compiled-tree";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** An icon is small. A larger drawing is not copied. */
const MAX_SVG_SOURCE = 64 * 1024;
const TAG_NAME = /^[A-Za-z][\w.:-]*$/;
const PROP_NAME = /^[A-Za-z_][\w:.-]*$/;

/**
 * One prop as the author writes it: a string as `name="value"`, `true` as a
 * bare name, and any other literal as an expression. Null for code.
 */
export function toAttribute(entry: CompiledEntry): MdxJsxAttribute | null {
  const { key, value } = entry;
  if (value.kind === "unsupported" || !/^[A-Za-z_$][\w$.:-]*$/.test(key)) return null;
  // A line break in a quoted value would take the indent of the element when it is written.
  if (value.kind === "string" && !value.value.includes("\n")) return { type: "mdxJsxAttribute", name: key, value: value.value };
  if (value.kind === "boolean" && value.value) return { type: "mdxJsxAttribute", name: key, value: null };
  const source = value.kind === "svg" ? svgSource(value.element) : literalSource(value);
  return source === null ? null : { type: "mdxJsxAttribute", name: key, value: { type: "mdxJsxAttributeValueExpression", value: source } };
}

/** The JavaScript text of a literal: `2`, `"a"`, `{ borderRadius: "0.5rem" }`. */
export function literalSource(value: CompiledValue): string | null {
  switch (value.kind) {
    case "string":
      return JSON.stringify(value.value);
    case "number":
      return Number.isFinite(value.value) ? String(value.value) : null;
    case "boolean":
      return String(value.value);
    case "null":
      return "null";
    case "array": {
      const items = value.items.map(literalSource);
      return items.every((item) => item !== null) ? `[${items.join(", ")}]` : null;
    }
    case "object": {
      const entries = value.entries.map(({ key, value: item }) => {
        const source = literalSource(item);
        return source === null ? null : `${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${source}`;
      });
      if (!entries.every((entry) => entry !== null)) return null;
      return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
    }
    case "svg":
    case "unsupported":
      return null;
  }
}

/**
 * The JSX text of an `<svg>` drawing, as the author wrote it: `<svg viewBox="0 0 24 24"><path d="…" /></svg>`.
 * Only tags, literal props and text. Null when a part is code or the drawing is too large.
 */
export function svgSource(element: CompiledElement): string | null {
  const source = elementSource(element);
  return source !== null && source.length <= MAX_SVG_SOURCE ? source : null;
}

function elementSource(element: CompiledElement): string | null {
  if (element.kind !== "html" || !TAG_NAME.test(element.name)) return null;
  const props = element.props.flatMap(({ key, value }) => {
    if (!PROP_NAME.test(key)) return [];
    if (value.kind === "string") {
      // One line, so the indent of the page cannot change the value. An SVG value reads any space as one.
      const text = value.value.replace(/\s+/g, " ");
      return [text.includes('"') ? `${key}={${JSON.stringify(text)}}` : `${key}="${text}"`];
    }
    if (value.kind === "number" && Number.isFinite(value.value)) return [`${key}={${value.value}}`];
    if (value.kind === "boolean" && value.value) return [key];
    // A style object or code: the drawing works without it.
    return [];
  });
  const children: string[] = [];
  for (const child of element.children) {
    if (child.type === "unsupported") return null;
    if (child.type === "text") {
      if (child.value.trim()) children.push(`{${JSON.stringify(child.value.replace(/\s+/g, " "))}}`);
      continue;
    }
    const source = elementSource(child);
    if (source === null) return null;
    children.push(source);
  }
  const open = [element.name, ...props].join(" ");
  return children.length === 0 ? `<${open} />` : `<${open}>${children.join("")}</${element.name}>`;
}
