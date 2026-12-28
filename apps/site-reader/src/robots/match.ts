import { normalizePath } from "./normalize";
import type { RobotsGroup, RobotsRule } from "./parse";

/**
 * The rules for a crawler: those of every group that names its product
 * token, else those of every `*` group (RFC 9309, 2.2.1). Null when no group
 * applies, which allows everything.
 */
export function rulesFor(groups: readonly RobotsGroup[], productToken: string): RobotsRule[] | null {
  const own = groups.filter((group) => group.agents.includes(productToken));
  const chosen = own.length > 0 ? own : groups.filter((group) => group.agents.includes("*"));
  return chosen.length > 0 ? chosen.flatMap((group) => group.rules) : null;
}

/**
 * Whether the rules allow a path with its query. The rule with the most
 * octets wins, and allow wins a tie (RFC 9309, 2.2.2).
 */
export function isAllowed(rules: readonly RobotsRule[], pathAndQuery: string): boolean {
  const path = normalizePath(pathAndQuery);
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    if (!ruleMatches(rule, path)) continue;
    if (!best || rule.length > best.length || (rule.length === best.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

/**
 * Matches without a regular expression. Taking each part at its first place
 * after the one before is correct when `*` is the only wildcard, and the
 * time is linear in the path for each part.
 */
function ruleMatches(rule: RobotsRule, path: string): boolean {
  const { parts, anchored } = rule;
  const first = parts[0]!;
  if (!path.startsWith(first)) return false;
  let position = first.length;
  if (parts.length === 1) return !anchored || position === path.length;

  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, position);
    if (found < 0) return false;
    position = found + part.length;
  }
  const last = parts[parts.length - 1]!;
  if (anchored) return path.length - last.length >= position && path.endsWith(last);
  return path.indexOf(last, position) >= 0;
}
