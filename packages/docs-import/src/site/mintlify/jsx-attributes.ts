import type { MdxJsxAttribute } from "mdast-util-mdx";

import type { CompiledEntry, CompiledValue } from "./compiled-tree";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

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
  const source = literalSource(value);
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
    case "unsupported":
      return null;
  }
}
