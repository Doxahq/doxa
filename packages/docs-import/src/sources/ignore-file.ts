/** Reads the common part of the `.gitignore` syntax, for `.mintignore`. */
export function createIgnore(source: string): (path: string) => boolean {
  const rules = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .slice(0, 500)
    .map((line) => ({ negated: line.startsWith("!"), segments: line.replace(/^!/, "").replace(/\/+$/, "").split("/") }));
  return (path) => {
    const segments = path.split("/");
    let isIgnored = false;
    for (const { negated, segments: pattern } of rules) if (matches(pattern, segments)) isIgnored = !negated;
    return isIgnored;
  };
}

/** A pattern matches a file, and everything in a folder. Without an inner slash it matches at any depth. */
function matches(pattern: readonly string[], path: readonly string[]): boolean {
  if (pattern.length === 1) return path.some((segment) => matchesSegment(pattern[0]!, segment));
  return matchesFrom(pattern[0] === "" ? pattern.slice(1) : pattern, path);
}

function matchesFrom(pattern: readonly string[], path: readonly string[]): boolean {
  const [first, ...rest] = pattern;
  if (first === undefined) return true;
  if (first === "**") return path.some((_segment, index) => matchesFrom(rest, path.slice(index)));
  return path.length > 0 && matchesSegment(first, path[0]!) && matchesFrom(rest, path.slice(1));
}

function matchesSegment(pattern: string, segment: string): boolean {
  const parts = pattern.split("*");
  if (parts.length === 1) return pattern === segment;
  const first = parts[0]!;
  const last = parts.at(-1)!;
  if (segment.length < first.length + last.length || !segment.startsWith(first) || !segment.endsWith(last)) return false;
  let position = first.length;
  for (const part of parts.slice(1, -1)) {
    const found = segment.indexOf(part, position);
    if (found < 0) return false;
    position = found + part.length;
  }
  return position <= segment.length - last.length;
}
