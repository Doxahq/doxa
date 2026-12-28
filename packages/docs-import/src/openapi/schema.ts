import { isRecord, readString } from "../text";
import type { Located } from "./spec";

const MAX_FIELD_DEPTH = 4;
const MAX_FIELDS = 200;
const MAX_EXAMPLE_DEPTH = 6;
const MAX_EXAMPLE_NODES = 400;

export interface SchemaScope {
  resolve(value: unknown, file: string): Located | null;
}

export interface SchemaField {
  /** A dotted path. `[]` marks the items of an array: `data[].id`. */
  name: string;
  type: string;
  required: boolean;
  description?: string;
  enumValues?: string[];
  defaultValue?: string;
  example?: string;
}

/** The fields of an object, with the fields in it, in one flat list. */
export function schemaFields(schema: Located, scope: SchemaScope, maxDepth = MAX_FIELD_DEPTH): SchemaField[] {
  const fields: SchemaField[] = [];
  const visit = (located: Located, prefix: string, depth: number) => {
    const object = objectOf(located, scope);
    for (const [name, value] of object.properties) {
      if (fields.length >= MAX_FIELDS) return;
      const property = scope.resolve(value.value, value.file);
      if (!property) continue;
      const path = prefix + name;
      fields.push(describeField(path, property, scope, object.required.has(name)));
      if (depth >= maxDepth) continue;
      const items = itemsOf(property, scope);
      visit(items ?? property, `${path}${items ? "[]" : ""}.`, depth + 1);
    }
  };
  const items = itemsOf(schema, scope);
  visit(items ?? schema, items ? "[]." : "", 1);
  return fields;
}

function describeField(name: string, property: Located, scope: SchemaScope, required: boolean): SchemaField {
  const { value } = property;
  const description = readString(value.description);
  const items = itemsOf(property, scope);
  const enumSource = Array.isArray(value.enum) ? value.enum : Array.isArray(items?.value.enum) ? items.value.enum : null;
  const enumValues = enumSource?.filter((entry) => entry !== null && typeof entry !== "object").slice(0, 500).map(String);
  const example = value.example ?? (Array.isArray(value.examples) ? value.examples[0] : undefined);
  return {
    name,
    type: typeLabel(property, scope),
    required,
    ...(description ? { description } : {}),
    ...(enumValues?.length ? { enumValues } : {}),
    ...(isScalar(value.default) ? { defaultValue: String(value.default) } : {}),
    ...(isScalar(example) ? { example: String(example) } : {}),
  };
}

function typeLabel(schema: Located, scope: SchemaScope, depth = 0): string {
  const { value, file } = schema;
  if (depth > 3) return "any";
  const options = [value.oneOf, value.anyOf].find((entry) => Array.isArray(entry)) as unknown[] | undefined;
  if (options) {
    const labels = options.slice(0, 20).flatMap((option) => {
      const located = scope.resolve(option, file);
      return located ? [typeLabel(located, scope, depth + 1)] : [];
    });
    return [...new Set(labels)].join(" | ") || "any";
  }
  const type = Array.isArray(value.type) ? value.type.filter((entry) => entry !== "null").map(String).join(" | ") : readString(value.type);
  if (type === "array" || (!type && value.items !== undefined)) {
    const items = scope.resolve(value.items, file);
    return `${items ? typeLabel(items, scope, depth + 1) : "any"}[]`;
  }
  if (!type) return value.properties !== undefined || value.allOf !== undefined ? "object" : Array.isArray(value.enum) ? "enum" : "any";
  const format = readString(value.format);
  return format && type !== "object" ? `${type}<${format}>` : type;
}

function itemsOf(schema: Located, scope: SchemaScope): Located | null {
  const isArray = schema.value.type === "array" || (Array.isArray(schema.value.type) && schema.value.type.includes("array"));
  return isArray || schema.value.items !== undefined ? scope.resolve(schema.value.items, schema.file) : null;
}

interface ObjectShape {
  properties: Map<string, Located>;
  required: Set<string>;
}

/** The properties of an object. All parts of `allOf` count, and only the first choice of `oneOf`. */
function objectOf(schema: Located, scope: SchemaScope, depth = 0): ObjectShape {
  const shape: ObjectShape = { properties: new Map(), required: new Set() };
  if (depth > 5) return shape;
  const { value, file } = schema;
  const choice = [value.oneOf, value.anyOf].find((entry) => Array.isArray(entry)) as unknown[] | undefined;
  const objectChoice = choice?.find((entry) => scope.resolve(entry, file)?.value.type !== "null");
  for (const part of [...(Array.isArray(value.allOf) ? value.allOf : []), ...(objectChoice ? [objectChoice] : [])]) {
    const located = scope.resolve(part, file);
    if (!located) continue;
    const inner = objectOf(located, scope, depth + 1);
    inner.properties.forEach((property, name) => shape.properties.set(name, property));
    inner.required.forEach((name) => shape.required.add(name));
  }
  if (isRecord(value.properties)) {
    for (const [name, property] of Object.entries(value.properties)) {
      if (isRecord(property)) shape.properties.set(name, { value: property, file });
    }
  }
  if (Array.isArray(value.required)) value.required.forEach((name) => shape.required.add(String(name)));
  return shape;
}

/** A JSON example of a schema: its own examples first, and the type for the rest. */
export function exampleOf(schema: Located, scope: SchemaScope): unknown {
  const budget = { nodes: MAX_EXAMPLE_NODES };
  const visit = (located: Located, depth: number): unknown => {
    const { value } = located;
    budget.nodes -= 1;
    if (value.example !== undefined) return value.example;
    if (Array.isArray(value.examples) && value.examples.length > 0) return value.examples[0];
    if (value.default !== undefined) return value.default;
    if (value.const !== undefined) return value.const;
    if (Array.isArray(value.enum) && value.enum.length > 0) return value.enum[0];
    const isDeep = depth >= MAX_EXAMPLE_DEPTH || budget.nodes <= 0;
    const items = itemsOf(located, scope);
    if (items) return isDeep ? [] : [visit(items, depth + 1)];
    const { properties } = objectOf(located, scope);
    if (properties.size > 0) {
      if (isDeep) return {};
      return Object.fromEntries(
        [...properties].flatMap(([name, property]) => {
          const resolved = scope.resolve(property.value, property.file);
          return resolved && budget.nodes > 0 ? [[name, visit(resolved, depth + 1)]] : [];
        }),
      );
    }
    const choices = [value.oneOf, value.anyOf].find((entry) => Array.isArray(entry)) as unknown[] | undefined;
    const first = choices ? scope.resolve(choices[0], located.file) : null;
    if (first && !isDeep) return visit(first, depth + 1);
    const type = Array.isArray(value.type) ? value.type[0] : value.type;
    if (type === "integer" || type === "number") return 123;
    if (type === "boolean") return true;
    if (type === "object") return {};
    return `<${typeof type === "string" ? type : "any"}>`;
  };
  return visit(schema, 0);
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
