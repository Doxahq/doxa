/**
 * The page tree that the compiled MDX of a Mintlify page describes. It holds
 * data only: the reader never runs the compiled code.
 */
export type CompiledValue =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "null" }
  | { kind: "array"; items: CompiledValue[] }
  /** Entries in their order. A list, so a key such as `__proto__` stays plain data. */
  | { kind: "object"; entries: CompiledEntry[] }
  /** An `<svg>` drawing that the author wrote as the value of a prop, such as `icon={<svg …/>}`. */
  | { kind: "svg"; element: CompiledElement }
  /** Code that is not a literal, such as a variable or a function. `source` is a short part of it. */
  | { kind: "unsupported"; source: string };

export interface CompiledEntry {
  key: string;
  value: CompiledValue;
}

/**
 * Where the name of an element comes from:
 * - `component`: a component of the page, such as `Card` or `Heading`.
 * - `markdown`: an element that Markdown syntax made, such as `_components.p`.
 * - `html`: an HTML tag that the author wrote, such as `<br />`.
 */
export type CompiledElementKind = "component" | "markdown" | "html";

export interface CompiledElement {
  type: "element";
  kind: CompiledElementKind;
  name: string;
  props: CompiledEntry[];
  children: CompiledNode[];
}

export interface CompiledText {
  type: "text";
  value: string;
}

/** A child that is code, such as `{count}` or a component that the page defines itself. */
export interface CompiledUnsupported {
  type: "unsupported";
  source: string;
}

export type CompiledNode = CompiledElement | CompiledText | CompiledUnsupported;

export function propOf(element: CompiledElement, key: string): CompiledValue | undefined {
  return element.props.find((entry) => entry.key === key)?.value;
}

export function stringPropOf(element: CompiledElement, key: string): string | undefined {
  const value = propOf(element, key);
  return value?.kind === "string" ? value.value : undefined;
}

/** The text of all string leaves below a node, in order. */
export function textOf(nodes: readonly CompiledNode[]): string {
  let text = "";
  for (const node of nodes) {
    if (node.type === "text") text += node.value;
    else if (node.type === "element") text += textOf(node.children);
  }
  return text;
}
