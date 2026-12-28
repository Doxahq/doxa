import type { FetchOutcome } from "../fetch-one";
import { SITE_READER_LIMITS } from "../limits";
import { ROBOTS_PRODUCT_TOKEN } from "../request-headers";
import { isAllowed, rulesFor } from "./match";
import { parseRobots, type RobotsRule } from "./parse";

export type RobotsPolicy =
  | { kind: "allow_all" }
  | { kind: "disallow_all" }
  | { kind: "rules"; rules: RobotsRule[] };

/**
 * The policy of an origin from the answer to its robots.txt (RFC 9309, 2.3.1):
 * a 4xx or too many redirects mean "no file", so everything is allowed. A
 * 5xx or no answer mean "unreachable", so nothing is. A 429 counts as
 * unreachable too: the site asks the reader to slow down.
 */
export function robotsPolicyOf(outcome: FetchOutcome): RobotsPolicy {
  if (outcome.ok) {
    const rules = rulesFor(parseRobots(new TextDecoder().decode(outcome.bytes), SITE_READER_LIMITS.robotsRules), ROBOTS_PRODUCT_TOKEN);
    return rules ? { kind: "rules", rules } : { kind: "allow_all" };
  }
  const { status } = outcome;
  if (status === null || status === 429 || status >= 500) return { kind: "disallow_all" };
  return { kind: "allow_all" };
}

export function policyAllows(policy: RobotsPolicy, url: URL): boolean {
  // RFC 9309, 2.2.2: robots.txt itself is always allowed.
  if (url.pathname === "/robots.txt") return true;
  if (policy.kind === "allow_all") return true;
  if (policy.kind === "disallow_all") return false;
  return isAllowed(policy.rules, url.pathname + url.search);
}
