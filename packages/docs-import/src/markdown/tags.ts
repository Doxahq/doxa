import { decodeEntities } from "../text";
import type { Props, PropValue } from "./nodes";

/** One tag of HTML, JSX or GitBook. The three share the same life: it opens, closes, or stands alone. */
export interface SourceTag {
  kind: "open" | "close" | "void";
  name: string;
  props: Props;
  /** The source text. It comes back as text when the tag turns out to be prose. */
  raw: string;
}

export interface ScannedTag {
  tag: SourceTag;
  end: number;
}

const MAX_TAG_LENGTH = 20_000;
const NAME = /[A-Za-z][\w.:-]*/y;
const SPACE = /\s*/y;
const ATTRIBUTE_NAME = /[^\s=>/"'{}<]+/y;
const UNQUOTED = /[^\s>"'<]+/y;

function matchAt(pattern: RegExp, text: string, index: number): string | null {
  pattern.lastIndex = index;
  return pattern.exec(text)?.[0] ?? null;
}

function skipSpace(text: string, index: number): number {
  return index + (matchAt(SPACE, text, index)?.length ?? 0);
}

/** Reads the HTML or JSX tag at `<`. Null when the text there is not a tag. */
export function scanAngleTag(text: string, start: number): ScannedTag | null {
  const closing = text[start + 1] === "/";
  const name = matchAt(NAME, text, start + (closing ? 2 : 1));
  if (!name) return null;
  let index = start + (closing ? 2 : 1) + name.length;
  // `<https://…>` and `<me@example.com>` are links.
  if (!/[\s/>]/.test(text[index] ?? "")) return null;
  const props: Props = {};
  const limit = Math.min(text.length, start + MAX_TAG_LENGTH);
  while (index < limit) {
    index = skipSpace(text, index);
    const char = text[index];
    if (char === ">") {
      const end = index + 1;
      return { tag: { kind: closing ? "close" : "open", name, props, raw: text.slice(start, end) }, end };
    }
    if (char === "/") {
      const end = skipSpace(text, index + 1);
      if (text[end] === ">") return { tag: { kind: closing ? "close" : "void", name, props, raw: text.slice(start, end + 1) }, end: end + 1 };
      index += 1;
      continue;
    }
    if (char === "{") {
      const end = braceEnd(text, index, limit);
      if (end === null) return null;
      index = end;
      continue;
    }
    const attribute = matchAt(ATTRIBUTE_NAME, text, index);
    if (!attribute) return null;
    index += attribute.length;
    const equals = skipSpace(text, index);
    if (text[equals] !== "=") {
      setProp(props, attribute, true);
      continue;
    }
    const value = scanValue(text, skipSpace(text, equals + 1), limit);
    if (!value) return null;
    setProp(props, attribute, value.value);
    index = value.end;
  }
  return null;
}

function setProp(props: Props, name: string, value: PropValue): void {
  if (name !== "__proto__") props[name] = value;
}

function scanValue(text: string, start: number, limit: number): { value: PropValue; end: number } | null {
  const char = text[start];
  if (char === '"' || char === "'") {
    const end = text.indexOf(char, start + 1);
    return end < 0 || end > limit ? null : { value: decodeEntities(text.slice(start + 1, end)), end: end + 1 };
  }
  if (char === "{") {
    const end = braceEnd(text, start, limit);
    return end === null ? null : { value: readExpression(text.slice(start + 1, end - 1)), end };
  }
  const value = matchAt(UNQUOTED, text, start);
  return value ? { value: decodeEntities(value), end: start + value.length } : null;
}

/** The index after the brace that closes the one at `start`. Strings and templates can hold braces. */
export function braceEnd(text: string, start: number, limit = text.length): number | null {
  let depth = 0;
  for (let index = start; index < limit; index += 1) {
    const char = text[index]!;
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index + 1;
    } else if (char === '"' || char === "'" || char === "`") {
      const end = stringEnd(text, index, limit);
      if (end !== null) index = end - 1;
    }
  }
  return null;
}

function stringEnd(text: string, start: number, limit: number): number | null {
  const quote = text[start]!;
  for (let index = start + 1; index < limit; index += 1) {
    const char = text[index];
    if (char === "\\") index += 1;
    else if (char === quote) return index + 1;
    else if (char === "\n" && quote !== "`") return null;
  }
  return null;
}

/** The value of a JSX expression when it is a literal. Nothing is evaluated. */
export function readExpression(source: string): PropValue {
  const code = source.trim();
  if (code === "true") return true;
  if (code === "false") return false;
  if (/^-?\d{1,15}(?:\.\d{1,15})?$/.test(code)) return Number(code);
  return readStringLiteral(code) ?? { code };
}

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "", "0": "" };

export function readStringLiteral(code: string): string | null {
  const quote = code[0];
  if (code.length < 2 || (quote !== '"' && quote !== "'" && quote !== "`") || stringEnd(code, 0, code.length) !== code.length) return null;
  const body = code.slice(1, -1);
  if (quote === "`" && /(^|[^\\])\$\{/.test(body)) return null;
  return body.replace(/\\(?:u\{?([0-9a-fA-F]{1,6})\}?|([\s\S]))/g, (_match, hex?: string, char?: string) => {
    if (hex) {
      const point = Number.parseInt(hex, 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : "";
    }
    return ESCAPES[char!] ?? (char === "\n" ? "" : char!);
  });
}

/** Reads the GitBook block tag at `{%`: `{% hint style="info" %}`, `{% endhint %}`. */
export function scanLiquidTag(text: string, start: number): ScannedTag | null {
  let index = skipSpace(text, start + 2);
  const name = /@?[A-Za-z][\w/-]*/y;
  const found = matchAt(name, text, index);
  if (!found) return null;
  index += found.length;
  const props: Props = {};
  const limit = Math.min(text.length, start + MAX_TAG_LENGTH);
  while (index < limit) {
    index = skipSpace(text, index);
    if (text.startsWith("%}", index)) {
      const closing = found.startsWith("end");
      return {
        tag: { kind: closing ? "close" : "open", name: `gb:${closing ? found.slice(3) : found}`, props, raw: text.slice(start, index + 2) },
        end: index + 2,
      };
    }
    const char = text[index];
    if (char === '"' || char === "'") {
      const value = scanValue(text, index, limit);
      if (!value) return null;
      if (props.src === undefined) setProp(props, "src", value.value);
      index = value.end;
      continue;
    }
    const attribute = /[^\s="'%]+/y;
    const key = matchAt(attribute, text, index);
    if (!key) {
      index += 1;
      continue;
    }
    index += key.length;
    if (text[index] !== "=") {
      setProp(props, key, true);
      continue;
    }
    const quoted = text[index + 1] === '"' || text[index + 1] === "'";
    const value = quoted ? scanValue(text, index + 1, limit) : bareValue(text, index + 1);
    if (!value) return null;
    setProp(props, key, value.value);
    index = value.end;
  }
  return null;
}

function bareValue(text: string, start: number): { value: string; end: number } {
  const value = matchAt(/[^\s%]*/y, text, start) ?? "";
  return { value, end: start + value.length };
}
