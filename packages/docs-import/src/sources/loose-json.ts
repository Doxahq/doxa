import { cleanSource, isRecord } from "../text";

/** Reads a config file. Comments and a comma after the last entry are common in them. */
export function parseLooseJson(source: string): unknown {
  const text = cleanSource(source);
  try {
    return JSON.parse(text);
  } catch {
    // The strict reader is fast, and most files need no more.
  }
  try {
    return JSON.parse(withoutTrailingCommas(withoutComments(text)));
  } catch {
    return undefined;
  }
}

const STRING_OR_COMMENT = /"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;

function withoutComments(text: string): string {
  return text.replace(STRING_OR_COMMENT, (match) => (match.startsWith('"') ? match : " "));
}

function withoutTrailingCommas(text: string): string {
  return text.replace(/"(?:[^"\\\n]|\\.)*"|,(?=\s*[}\]])/g, (match) => (match === "," ? "" : match));
}

const MAX_REFERENCE_DEPTH = 10;
/** A few files that name each other many times would grow without end. */
const MAX_REFERENCES = 1_000;

/** Gives the content of a file and its folder. A path is relative to the file that names it. */
type ReadReference = (path: string, folder: string) => { value: unknown; folder: string } | undefined;

/** Replaces each `{"$ref": "./navigation.json"}` of a config by the file that it names. */
export function resolveReferences(config: unknown, rootFolder: string, readFile: ReadReference): unknown {
  let count = 0;
  const resolve = (value: unknown, folder: string, depth: number): unknown => {
    if (Array.isArray(value)) {
      return value.flatMap((entry) => {
        const resolved = resolve(entry, folder, depth);
        // A list can name a file that holds more entries of the list.
        return isRecord(entry) && typeof entry.$ref === "string" && Array.isArray(resolved) ? resolved : [resolved];
      });
    }
    if (!isRecord(value)) return value;
    if (typeof value.$ref === "string") {
      count += 1;
      if (depth >= MAX_REFERENCE_DEPTH || count > MAX_REFERENCES) return undefined;
      const { $ref, ...rest } = value;
      const file = readFile($ref as string, folder);
      const target = file && resolve(file.value, file.folder, depth + 1);
      return isRecord(target) ? { ...target, ...rest } : target;
    }
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, resolve(entry, folder, depth)]));
  };
  return resolve(config, rootFolder, 0);
}
