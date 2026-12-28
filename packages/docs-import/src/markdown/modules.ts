import { readStringLiteral } from "./tags";
import { splitFences } from "./scan";

export interface PageModules {
  /** The source without its `import` and `export` lines. */
  body: string;
  /** Local name → file, for `import Intro from "/snippets/intro.mdx"`. */
  defaultImports: Map<string, string>;
  /** Local name → file and its name there. */
  namedImports: Map<string, { file: string; name: string }>;
  /** `export const version = "1.2"`. */
  values: Map<string, string>;
}

const IMPORT = /^import\s+(?:([\w$*{},\s]{1,2000}?)\s+from\s+)?["']([^"'\n]{1,500})["'][ \t]*;?[ \t]*(?:\n|$)/;
const DECLARATION = /^(?:export\s+(?:default\s+)?)?(?:const|let|var|function|async\s+function|class)\s+[\w$]|^export\s+(?:default\b|\{|\*)/;

/**
 * Takes the JavaScript lines out of an MDX page. The converter never runs them:
 * it only reads the names of snippet files and plain text values.
 */
export function readModules(source: string): PageModules {
  const modules: PageModules = { body: source, defaultImports: new Map(), namedImports: new Map(), values: new Map() };
  if (!/^(?:import|export)\b/m.test(source)) return modules;
  modules.body = splitFences(source).map((span) => (span.code ? span.text : readSpan(span.text, modules))).join("");
  return modules;
}

function readSpan(prose: string, modules: PageModules): string {
  let output = "";
  let position = 0;
  const start = /^(?:import|export)\b/gm;
  for (let match = start.exec(prose); match; match = start.exec(prose)) {
    const rest = prose.slice(match.index, match.index + 100_000);
    const imported = IMPORT.exec(rest);
    const length = imported ? imported[0].length : DECLARATION.test(rest) ? declarationLength(rest) : 0;
    if (length === 0) continue;
    if (imported) addImport(imported[1] ?? "", imported[2]!, modules);
    else addValue(rest.slice(0, length), modules);
    output += prose.slice(position, match.index);
    position = match.index + length;
    start.lastIndex = Math.max(position, match.index + 1);
  }
  return output + prose.slice(position);
}

function addImport(names: string, file: string, modules: PageModules): void {
  const named = /\{([^{}]*)\}/.exec(names);
  const defaultName = names.replace(/\{[^{}]*\}/, "").replace(/,/g, "").trim();
  if (/^[\w$]+$/.test(defaultName)) modules.defaultImports.set(defaultName, file);
  for (const part of named?.[1]?.split(",") ?? []) {
    const [name, alias] = part.trim().split(/\s+as\s+/);
    if (name) modules.namedImports.set(alias ?? name, { file, name });
  }
}

function addValue(declaration: string, modules: PageModules): void {
  const match = /^export\s+const\s+([\w$]{1,100})\s*(?::\s*string\s*)?=\s*([\s\S]+?);?\s*$/.exec(declaration.slice(0, 5_000));
  if (!match) return;
  const value = /^-?\d+(?:\.\d+)?$/.test(match[2]!) ? match[2]! : readStringLiteral(match[2]!);
  if (typeof value === "string") modules.values.set(match[1]!, value);
}

/** The end of a declaration: the first line end where all brackets are closed. */
function declarationLength(source: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quote) {
      if (char === "\\") index += 1;
      // JSX text can hold an apostrophe, so a quote never goes past its line.
      else if (char === quote || (char === "\n" && quote !== "`")) quote = null;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{" || char === "(" || char === "[") depth += 1;
    else if (char === "}" || char === ")" || char === "]") depth -= 1;
    if (char === "\n" && !quote && depth <= 0 && !/(?:=>?|[,(&|?:+])[ \t]*$/.test(source.slice(Math.max(0, index - 40), index))) return index + 1;
  }
  return source.length;
}
