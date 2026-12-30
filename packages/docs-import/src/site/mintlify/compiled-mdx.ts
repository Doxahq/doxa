import { parse, type CallExpression, type Expression, type FunctionDeclaration, type Node, type Pattern, type SpreadElement, type Statement } from "acorn";

import type { CompiledElement, CompiledElementKind, CompiledEntry, CompiledNode, CompiledValue } from "./compiled-tree";
import { excerpt, propertyKey, readConstantValue, readTextTemplate, readValue, templateText, type Constants, type TextTemplate } from "./compiled-values";

export interface CompiledMdxLimits {
  /** Characters of compiled code. */
  maxSourceLength: number;
  /** Elements and texts of one page. */
  maxNodes: number;
  /** Elements inside each other. */
  maxDepth: number;
}

export const COMPILED_MDX_LIMITS: CompiledMdxLimits = { maxSourceLength: 8_000_000, maxNodes: 200_000, maxDepth: 200 };

export type CompiledMdxResult =
  | { ok: true; nodes: CompiledNode[] }
  | { ok: false; reason: "too_large" | "unreadable" | "too_deep" };

/** The names that the compiled code gives the JSX helpers and the page components. */
interface Bindings {
  jsx: Set<string>;
  fragment: Set<string>;
  /** Local name → component name, from `const {CodeBlock, Heading} = _components`. */
  components: Map<string, string>;
  /** The local name of the `_components` object. */
  componentsObject: string;
}

class LimitError extends Error {
  readonly reason: "too_large" | "too_deep";

  constructor(reason: "too_large" | "too_deep") {
    super(reason);
    this.reason = reason;
  }
}

/**
 * Reads the compiled MDX of a Mintlify page as data. It parses the code with
 * acorn and walks the `_jsx` calls that `_createMdxContent` returns. It never
 * runs the code.
 */
export function parseCompiledMdx(source: string, limits: CompiledMdxLimits = COMPILED_MDX_LIMITS): CompiledMdxResult {
  if (source.length > limits.maxSourceLength) return { ok: false, reason: "too_large" };
  let program;
  try {
    program = parse(source, { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true });
  } catch {
    // A syntax error, or a stack overflow on code nested too deep.
    return { ok: false, reason: "unreadable" };
  }
  const statements = program.body.filter(isStatement);
  const content = statements.find((statement): statement is FunctionDeclaration => statement.type === "FunctionDeclaration" && statement.id.name === "_createMdxContent");
  if (!content) return { ok: false, reason: "unreadable" };
  const bindings = readBindings(statements, bodyOf(content));
  const result = bodyOf(content).find((statement) => statement.type === "ReturnStatement");
  if (!result || result.type !== "ReturnStatement" || !result.argument) return { ok: true, nodes: [] };
  try {
    const constants = readConstants(source, [...statements, ...bodyOf(content)]);
    return { ok: true, nodes: new TreeReader(source, bindings, constants, limits).read(result.argument, 0) };
  } catch (error) {
    if (error instanceof LimitError) return { ok: false, reason: error.reason };
    if (error instanceof RangeError) return { ok: false, reason: "too_deep" };
    throw error;
  }
}

class TreeReader {
  private count = 0;
  private readonly source: string;
  private readonly bindings: Bindings;
  private readonly constants: Constants;
  private readonly limits: CompiledMdxLimits;

  constructor(source: string, bindings: Bindings, constants: Constants, limits: CompiledMdxLimits) {
    this.source = source;
    this.bindings = bindings;
    this.constants = constants;
    this.limits = limits;
  }

  /** One child expression. A fragment gives its children. */
  read(node: Expression | SpreadElement, depth: number): CompiledNode[] {
    if (depth > this.limits.maxDepth) throw new LimitError("too_deep");
    this.count += 1;
    if (this.count > this.limits.maxNodes) throw new LimitError("too_large");
    switch (node.type) {
      case "Literal":
        if (node.value === null || typeof node.value === "boolean") return [];
        if (typeof node.value === "string" || typeof node.value === "number") return [{ type: "text", value: String(node.value) }];
        return [this.unsupported(node)];
      case "TemplateLiteral": {
        const text = templateText(node);
        return text === null ? [this.unsupported(node)] : [{ type: "text", value: text }];
      }
      case "ArrayExpression":
        return node.elements.flatMap((element) => (element ? this.read(element, depth + 1) : []));
      case "CallExpression":
        return this.readCall(node, depth);
      case "Identifier":
      case "MemberExpression": {
        // `{strings.intro}`: a constant of the page with a literal value.
        const value = readValue(node, this.source, this.constants);
        return value.kind === "string" || value.kind === "number" ? [{ type: "text", value: String(value.value) }] : [this.unsupported(node)];
      }
      default:
        return [this.unsupported(node)];
    }
  }

  private readCall(node: CallExpression, depth: number): CompiledNode[] {
    const [type, props] = node.arguments;
    if (node.callee.type !== "Identifier" || !this.bindings.jsx.has(node.callee.name)) {
      // `{strings.installSDK("DSPy")}`: a text function of the page.
      const value = readValue(node, this.source, this.constants);
      return value.kind === "string" ? [{ type: "text", value: value.value }] : [this.unsupported(node)];
    }
    if (!type || type.type === "SpreadElement") return [this.unsupported(node)];
    const children: CompiledNode[] = [];
    const entries: CompiledEntry[] = [];
    if (props?.type === "ObjectExpression") {
      for (const property of props.properties) {
        if (property.type !== "Property" || property.computed || property.kind !== "init") {
          entries.push({ key: "...", value: { kind: "unsupported", source: excerpt(this.source, property) } });
          continue;
        }
        const key = propertyKey(property.key);
        if (key === "children") children.push(...this.read(property.value, depth + 1));
        else if (key !== null) entries.push({ key, value: this.propValue(property.value, depth) });
      }
    } else if (props) {
      entries.push({ key: "...", value: { kind: "unsupported", source: excerpt(this.source, props) } });
    }
    if (type.type === "Identifier" && this.bindings.fragment.has(type.name)) return children;
    const named = this.elementName(type);
    if (!named) return [this.unsupported(node)];
    const element: CompiledElement = { type: "element", kind: named.kind, name: named.name, props: entries, children };
    return [element];
  }

  /** A literal, or an `<svg>` drawing: an icon that the author drew in the page. Never any other element. */
  private propValue(node: Expression, depth: number): CompiledValue {
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || !this.bindings.jsx.has(node.callee.name)) {
      return readValue(node, this.source, this.constants);
    }
    const [element] = this.read(node, depth + 1);
    if (element?.type === "element" && element.kind === "html" && element.name === "svg") return { kind: "svg", element };
    return { kind: "unsupported", source: excerpt(this.source, node) };
  }

  /** `Card`, `_components.p`, `"br"` or `Tree.Folder`. Null for a component that the page defines itself. */
  private elementName(type: Expression): { kind: CompiledElementKind; name: string } | null {
    const tag = type.type === "Literal" && typeof type.value === "string" ? type.value : type.type === "TemplateLiteral" ? templateText(type) : null;
    if (tag !== null) return /^[a-z][\w.:-]*$/i.test(tag) ? { kind: "html", name: tag } : null;
    if (type.type === "Identifier") {
      const name = this.bindings.components.get(type.name);
      return name ? { kind: "component", name } : null;
    }
    if (type.type !== "MemberExpression" || type.object.type === "Super") return null;
    const property = type.computed ? (type.property.type === "Literal" && typeof type.property.value === "string" ? type.property.value : null) : type.property.type === "Identifier" ? type.property.name : null;
    if (property === null) return null;
    if (type.object.type === "Identifier" && type.object.name === this.bindings.componentsObject) {
      return /^[A-Z]/.test(property) ? { kind: "component", name: property } : { kind: "markdown", name: property };
    }
    const parent = this.elementName(type.object);
    return parent?.kind === "component" ? { kind: "component", name: `${parent.name}.${property}` } : null;
  }

  private unsupported(node: Node): CompiledNode {
    return { type: "unsupported", source: excerpt(this.source, node) };
  }
}

const MAX_CONSTANTS = 1_000;

/**
 * The `const` declarations of the page whose values are literals, in order: a
 * page can keep its texts in `export const strings = { … }`. A constant that
 * is code stays unknown, so the parts that use it are reported.
 */
function readConstants(source: string, statements: readonly Statement[]): Constants {
  const values = new Map<string, CompiledValue>();
  const templates = new Map<string, TextTemplate>();
  const constants: Constants = { values, templates };
  for (const statement of statements) {
    if (statement.type !== "VariableDeclaration" || statement.kind !== "const") continue;
    for (const { id, init } of statement.declarations) {
      if (id.type !== "Identifier" || !init || values.size + templates.size >= MAX_CONSTANTS) continue;
      const template = readTextTemplate(init);
      if (template) templates.set(id.name, template);
      if (init.type === "ObjectExpression") {
        for (const property of init.properties) {
          const key = property.type === "Property" && !property.computed ? propertyKey(property.key) : null;
          const entry = key === null || property.type !== "Property" ? null : readTextTemplate(property.value);
          if (entry && templates.size < MAX_CONSTANTS) templates.set(`${id.name}.${key}`, entry);
        }
      }
      const value = readConstantValue(init, source, constants);
      if (value.kind !== "unsupported") values.set(id.name, value);
    }
  }
  return constants;
}

function readBindings(program: readonly Statement[], content: readonly Statement[]): Bindings {
  const bindings: Bindings = { jsx: new Set(), fragment: new Set(), components: new Map(), componentsObject: "_components" };
  for (const statement of [...program, ...content]) {
    if (statement.type !== "VariableDeclaration") continue;
    for (const declarator of statement.declarations) {
      const init = declarator.init;
      if (declarator.id.type === "Identifier" && init?.type === "ObjectExpression" && content.includes(statement)) {
        // `const _components = { a: "a", ..._provideComponents(), ...props.components }`.
        if (init.properties.some((property) => property.type === "SpreadElement")) bindings.componentsObject = declarator.id.name;
        continue;
      }
      if (declarator.id.type !== "ObjectPattern" || !init) continue;
      const fromArguments = init.type === "MemberExpression" && init.object.type === "Identifier" && init.object.name === "arguments";
      const fromComponents = init.type === "Identifier" && init.name === bindings.componentsObject;
      for (const [key, local] of patternNames(declarator.id)) {
        if (fromArguments && /^jsxs?$|^jsxDEV$/.test(key)) bindings.jsx.add(local);
        else if (fromArguments && key === "Fragment") bindings.fragment.add(local);
        else if (fromComponents) bindings.components.set(local, key);
      }
    }
  }
  if (bindings.jsx.size === 0) ["_jsx", "_jsxs"].forEach((name) => bindings.jsx.add(name));
  if (bindings.fragment.size === 0) bindings.fragment.add("_Fragment");
  return bindings;
}

/** `{CodeBlock, Note: Callout}` → `[["CodeBlock", "CodeBlock"], ["Note", "Callout"]]`. */
function patternNames(pattern: Extract<Pattern, { type: "ObjectPattern" }>): [string, string][] {
  return pattern.properties.flatMap((property): [string, string][] => {
    if (property.type !== "Property" || property.computed) return [];
    const key = propertyKey(property.key);
    const local = property.value.type === "Identifier" ? property.value.name : null;
    return key !== null && local !== null ? [[key, local]] : [];
  });
}

function bodyOf(fn: FunctionDeclaration): Statement[] {
  // The acorn types call the body one statement. It is a list.
  const body: unknown = fn.body.body;
  return Array.isArray(body) ? body.filter(isStatement) : [];
}

function isStatement(value: unknown): value is Statement {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string" && !/^(?:Import|Export)/.test(value.type);
}
