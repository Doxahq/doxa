import type { CallExpression, Expression, MemberExpression, Node, ObjectExpression, SpreadElement, TemplateLiteral } from "acorn";

import type { CompiledEntry, CompiledValue } from "./compiled-tree";

const MAX_EXCERPT = 120;
/** Props hold small values. A deeper value is not copied. */
const MAX_VALUE_DEPTH = 24;

/** A short part of the code of a node, for the report. */
export function excerpt(source: string, node: Node): string {
  const text = source.slice(node.start, Math.min(node.end, node.start + MAX_EXCERPT)).replace(/\s+/g, " ");
  return node.end - node.start > MAX_EXCERPT ? `${text}…` : text;
}

/** The text of a template literal without expressions, or null. */
export function templateText(node: TemplateLiteral): string | null {
  if (node.expressions.length > 0 || node.quasis.length !== 1) return null;
  return node.quasis[0]!.value.cooked ?? null;
}

/**
 * A text function of the page: `(tool) => \`Install the ${tool} SDK\``. Its
 * body is a template that only puts its parameters in, so a call with literal
 * arguments gives a text without running anything.
 */
export interface TextTemplate {
  params: string[];
  /** The text parts, one more than the slots. */
  texts: string[];
  /** The parameter index of each slot. */
  slots: number[];
}

/** Constants of the page module: literal values (`const strings = { … }`), and text functions by `name` or `name.key`. */
export interface Constants {
  values: ReadonlyMap<string, CompiledValue>;
  templates: ReadonlyMap<string, TextTemplate>;
}

const NO_CONSTANTS: Constants = { values: new Map(), templates: new Map() };

/**
 * A literal value as data, also a constant of the page or a part of one
 * (`strings.title`). Anything else becomes `unsupported`: the reader never
 * runs it.
 */
export function readValue(node: Expression | SpreadElement, source: string, constants: Constants = NO_CONSTANTS, depth = 0): CompiledValue {
  const unsupported: CompiledValue = { kind: "unsupported", source: excerpt(source, node) };
  if (depth > MAX_VALUE_DEPTH) return unsupported;
  switch (node.type) {
    case "Identifier":
      return constants.values.get(node.name) ?? unsupported;
    case "MemberExpression":
      return memberValue(node, source, constants, depth) ?? unsupported;
    case "CallExpression":
      return templateCall(node, source, constants, depth) ?? unsupported;
    case "Literal":
      if (typeof node.value === "string") return { kind: "string", value: node.value };
      if (typeof node.value === "number") return { kind: "number", value: node.value };
      if (typeof node.value === "boolean") return { kind: "boolean", value: node.value };
      return node.value === null && node.regex === undefined && node.bigint === undefined ? { kind: "null" } : unsupported;
    case "TemplateLiteral": {
      const text = templateText(node);
      return text === null ? unsupported : { kind: "string", value: text };
    }
    case "UnaryExpression":
      return node.operator === "-" && node.argument.type === "Literal" && typeof node.argument.value === "number"
        ? { kind: "number", value: -node.argument.value }
        : unsupported;
    case "ArrayExpression": {
      const items: CompiledValue[] = [];
      for (const element of node.elements) {
        if (element === null) return unsupported;
        const item = readValue(element, source, constants, depth + 1);
        if (item.kind === "unsupported") return unsupported;
        items.push(item);
      }
      return { kind: "array", items };
    }
    case "ObjectExpression": {
      const entries = readEntries(node, source, constants, depth + 1);
      return entries === null ? unsupported : { kind: "object", entries };
    }
    default:
      return unsupported;
  }
}

/**
 * The value of a `const` of the page. An object keeps its literal entries
 * also when others are code, such as `strings = { title: "…", label: (name) => … }`:
 * those stay `unsupported`, and a part that uses one is reported.
 */
export function readConstantValue(node: Expression, source: string, constants: Constants): CompiledValue {
  if (node.type !== "ObjectExpression") return readValue(node, source, constants);
  const entries: CompiledEntry[] = [];
  for (const property of node.properties) {
    if (property.type !== "Property" || property.kind !== "init" || property.method || property.computed) continue;
    const key = propertyKey(property.key);
    if (key !== null) entries.push({ key, value: readValue(property.value, source, constants, 1) });
  }
  return { kind: "object", entries };
}

/** The plain `key: value` entries of an object, or null when one of them is code. */
function readEntries(node: ObjectExpression, source: string, constants: Constants, depth: number): CompiledEntry[] | null {
  const entries: CompiledEntry[] = [];
  for (const property of node.properties) {
    if (property.type !== "Property" || property.kind !== "init" || property.method || property.computed) return null;
    const key = propertyKey(property.key);
    if (key === null) return null;
    const value = readValue(property.value, source, constants, depth);
    if (value.kind === "unsupported") return null;
    entries.push({ key, value });
  }
  return entries;
}

/** `strings.title`, `items[0]` or `strings["a-b"]` of a constant. Null when it is not one. */
function memberValue(node: MemberExpression, source: string, constants: Constants, depth: number): CompiledValue | null {
  if (node.object.type === "Super" || node.optional) return null;
  const key = node.computed
    ? node.property.type === "Literal" && (typeof node.property.value === "string" || typeof node.property.value === "number") ? String(node.property.value) : null
    : node.property.type === "Identifier" ? node.property.name : null;
  if (key === null) return null;
  const object = readValue(node.object, source, constants, depth + 1);
  if (object.kind === "object") return object.entries.find((entry) => entry.key === key)?.value ?? null;
  if (object.kind === "array" && /^\d+$/.test(key)) return object.items[Number(key)] ?? null;
  return null;
}

/** `strings.installSDK(\`DSPy\`)`: a text function of the page called with literal texts or numbers. */
function templateCall(node: CallExpression, source: string, constants: Constants, depth: number): CompiledValue | null {
  const name = calleeName(node.callee);
  const template = name === null ? undefined : constants.templates.get(name);
  if (!template || node.arguments.length > template.params.length) return null;
  const args: string[] = [];
  for (const argument of node.arguments) {
    const value = readValue(argument, source, constants, depth + 1);
    if (value.kind !== "string" && value.kind !== "number") return null;
    args.push(String(value.value));
  }
  let text = template.texts[0]!;
  for (const [index, slot] of template.slots.entries()) text += (args[slot] ?? "undefined") + template.texts[index + 1]!;
  return { kind: "string", value: text };
}

/** `name` or `name.key`, the keys of `Constants.templates`. */
export function calleeName(callee: CallExpression["callee"]): string | null {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed && !callee.optional && callee.object.type === "Identifier" && callee.property.type === "Identifier") {
    return `${callee.object.name}.${callee.property.name}`;
  }
  return null;
}

/** A text template of an arrow function, or null for any other code. */
export function readTextTemplate(node: Expression): TextTemplate | null {
  if (node.type !== "ArrowFunctionExpression" || node.async || node.generator) return null;
  const params = node.params.map((param) => (param.type === "Identifier" ? param.name : null));
  if (!params.every((param): param is string => param !== null)) return null;
  const body = node.body;
  if (body.type === "Literal" && typeof body.value === "string") return { params, texts: [body.value], slots: [] };
  if (body.type !== "TemplateLiteral") return null;
  const texts = body.quasis.map((quasi) => quasi.value.cooked);
  const slots = body.expressions.map((expression) => (expression.type === "Identifier" ? params.indexOf(expression.name) : -1));
  if (!texts.every((text): text is string => typeof text === "string") || slots.some((slot) => slot < 0)) return null;
  return { params, texts, slots };
}

/** `name`, `"data-path"` or `0` as a key. */
export function propertyKey(key: Expression): string | null {
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal" && (typeof key.value === "string" || typeof key.value === "number")) return String(key.value);
  return null;
}
