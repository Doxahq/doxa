import { normalizePath } from "./normalize";

/** One allow or disallow line, ready to match. */
export interface RobotsRule {
  allow: boolean;
  /** The parts between `*` wildcards, normalized. The first matches at the start of the path. */
  parts: string[];
  /** The rule ends with `$`: the path must end where the rule ends. */
  anchored: boolean;
  /** Octets of the rule, for "the longest match wins". */
  length: number;
}

export interface RobotsGroup {
  /** Product tokens in lower case, or `*`. */
  agents: string[];
  rules: RobotsRule[];
}

/**
 * Groups of a robots.txt (RFC 9309, 2.2): one or more `user-agent` lines,
 * then rules, up to the next `user-agent` line after a rule. Rules before
 * the first group and lines of other records are left out. At most
 * `maxRules` rules are kept.
 */
export function parseRobots(text: string, maxRules: number): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let inAgentLines = false;
  let ruleCount = 0;

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      if (!current || !inAgentLines) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(agentToken(value));
      inAgentLines = true;
    } else if (key === "allow" || key === "disallow") {
      inAgentLines = false;
      if (!current || !value || ruleCount >= maxRules) continue;
      current.rules.push(compileRule(key === "allow", value));
      ruleCount += 1;
    }
  }
  return groups;
}

/** `DoxaImporter/1.0` → `doxaimporter`. The value `*` stays `*`. */
function agentToken(value: string): string {
  if (value.startsWith("*")) return "*";
  return /^[A-Za-z_-]*/.exec(value)![0].toLowerCase();
}

function compileRule(allow: boolean, pattern: string): RobotsRule {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const parts = body.split("*").map(normalizePath);
  const length = parts.reduce((sum, part) => sum + part.length, 0) + (parts.length - 1) + (anchored ? 1 : 0);
  return { allow, parts, anchored, length };
}
