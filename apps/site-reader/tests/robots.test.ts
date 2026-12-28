import { describe, expect, test } from "vitest";

import { isAllowed, rulesFor } from "../src/robots/match";
import { parseRobots } from "../src/robots/parse";
import { RobotsCache } from "../src/robots/cache";
import { policyAllows, robotsPolicyOf } from "../src/robots/policy";
import { ROBOTS_PRODUCT_TOKEN } from "../src/request-headers";

function allows(robots: string, path: string): boolean {
  const rules = rulesFor(parseRobots(robots, 20_000), ROBOTS_PRODUCT_TOKEN);
  return rules === null || isAllowed(rules, path);
}

describe("robots.txt groups (RFC 9309, 2.2.1)", () => {
  const robots = [
    "User-Agent: *",
    "Disallow: /*.gif$",
    "Disallow: /example/",
    "Allow: /publications/",
    "",
    "User-Agent: foobot",
    "Disallow:/",
    "Allow:/example/page.html",
    "Allow:/example/allowed.gif",
    "",
    "User-Agent: barbot",
    "User-Agent: bazbot",
    "Disallow: /example/page.html",
    "",
    "User-Agent: quxbot",
  ].join("\n");

  test("parses the example of the RFC into four groups", () => {
    const groups = parseRobots(robots, 20_000);
    expect(groups.map((group) => group.agents)).toEqual([["*"], ["foobot"], ["barbot", "bazbot"], ["quxbot"]]);
    expect(groups[1]!.rules.map((rule) => rule.allow)).toEqual([false, true, true]);
    expect(rulesFor(groups, "quxbot")).toEqual([]);
  });

  test("uses the DoxaImporter group over *, and * when no group names it", () => {
    const own = "User-agent: *\nDisallow: /\n\nUser-agent: DoxaImporter/1.0\nAllow: /\nDisallow: /private\n";
    expect(allows(own, "/guide")).toBe(true);
    expect(allows(own, "/private/a")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /\n", "/guide")).toBe(false);
    expect(allows("User-agent: otherbot\nDisallow: /\n", "/guide")).toBe(true);
  });

  test("matches the product token without case, and merges groups that name it", () => {
    const merged = "User-agent: doxaimporter\nDisallow: /a\n\nUser-agent: DOXAIMPORTER\nDisallow: /b\n";
    expect(allows(merged, "/a")).toBe(false);
    expect(allows(merged, "/b")).toBe(false);
    expect(allows(merged, "/c")).toBe(true);
  });

  test("ignores comments, rules before any group, other records and empty rules", () => {
    const text = "Disallow: /early\n# comment\nUser-agent: * # all\nSitemap: https://a.com/s.xml\nDisallow: /x # no\nDisallow:\nCrawl-delay: 5\n";
    expect(allows(text, "/early")).toBe(true);
    expect(allows(text, "/x/1")).toBe(false);
    expect(allows(text, "/y")).toBe(true);
  });

  test("keeps at most the given number of rules", () => {
    const text = `User-agent: *\n${Array.from({ length: 50 }, (_, index) => `Disallow: /p${index}`).join("\n")}`;
    expect(parseRobots(text, 10)[0]!.rules).toHaveLength(10);
  });
});

describe("robots.txt matching (RFC 9309, 2.2.2 and 2.2.3)", () => {
  test("the longest match wins, and allow wins a tie", () => {
    expect(allows("User-agent: *\nAllow: /p\nDisallow: /\n", "/page")).toBe(true);
    expect(allows("User-agent: *\nAllow: /folder\nDisallow: /folder\n", "/folder/page")).toBe(true);
    expect(allows("User-agent: *\nAllow: /page\nDisallow: /*.htm\n", "/page.htm")).toBe(false);
    expect(allows("User-agent: *\nAllow: /$\nDisallow: /\n", "/")).toBe(true);
    expect(allows("User-agent: *\nAllow: /$\nDisallow: /\n", "/page.htm")).toBe(false);
  });

  test("* matches any sequence, and $ ends the path", () => {
    const text = "User-agent: *\nDisallow: /*.gif$\nDisallow: /fish*.php\n";
    expect(allows(text, "/a/b.gif")).toBe(false);
    expect(allows(text, "/a/b.gif?x=1")).toBe(true);
    expect(allows(text, "/fish.php")).toBe(false);
    expect(allows(text, "/fishheads/catfish.php?parameters")).toBe(false);
    expect(allows(text, "/Fish.PHP")).toBe(true);
  });

  test("a rule matches the query too", () => {
    expect(allows("User-agent: *\nDisallow: /search?q=\n", "/search?q=docs")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /*?\n", "/page?x")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /*?\n", "/page")).toBe(true);
  });

  test("compares percent-encoded and plain forms as the RFC says", () => {
    // %2A and %24 in a rule are a literal * and $ in the address.
    expect(allows("User-agent: *\nDisallow: /path/file-with-a-%2A.html\n", "/path/file-with-a-*.html")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /path/foo-%24\n", "/path/foo-$")).toBe(false);
    // An encoded unreserved character is the same as the plain one; hex case does not matter.
    expect(allows("User-agent: *\nDisallow: /%7Ejoe/\n", "/~joe/index.html")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /a%2fb\n", "/a%2Fb")).toBe(false);
    // Non-ASCII in a rule matches the UTF-8 encoding in the address.
    expect(allows("User-agent: *\nDisallow: /foo/bar/ツ\n", "/foo/bar/%E3%83%84")).toBe(false);
  });

  test("never blocks robots.txt itself", () => {
    const policy = { kind: "disallow_all" } as const;
    expect(policyAllows(policy, new URL("https://docs.acme.com/robots.txt"))).toBe(true);
    expect(policyAllows(policy, new URL("https://docs.acme.com/guide"))).toBe(false);
  });
});

describe("robots.txt answers (RFC 9309, 2.3.1)", () => {
  const failure = (status: number | null) => robotsPolicyOf({ ok: false, status, reason: "http_error" });

  test("a 4xx allows everything, a 5xx, a 429 or no answer allows nothing", () => {
    expect(failure(404)).toEqual({ kind: "allow_all" });
    expect(failure(401)).toEqual({ kind: "allow_all" });
    expect(failure(403)).toEqual({ kind: "allow_all" });
    expect(failure(500)).toEqual({ kind: "disallow_all" });
    expect(failure(503)).toEqual({ kind: "disallow_all" });
    expect(failure(429)).toEqual({ kind: "disallow_all" });
    expect(failure(null)).toEqual({ kind: "disallow_all" });
  });

  test("too many redirects count as no file", () => {
    expect(robotsPolicyOf({ ok: false, status: 301, reason: "no_answer" })).toEqual({ kind: "allow_all" });
  });

  test("a file without a group for the reader allows everything", () => {
    const bytes = new TextEncoder().encode("User-agent: otherbot\nDisallow: /\n");
    expect(robotsPolicyOf({ ok: true, finalUrl: "https://a.com/robots.txt", contentType: "text/plain", bytes })).toEqual({ kind: "allow_all" });
  });
});

describe("RobotsCache", () => {
  const policy = { kind: "allow_all" } as const;

  test("keeps a policy for its time to live", () => {
    const cache = new RobotsCache({ ttlMs: 600_000, maxOrigins: 500 });
    cache.set("https://a.com", policy, 0);
    expect(cache.get("https://a.com", 599_999)).toEqual(policy);
    expect(cache.get("https://a.com", 600_000)).toBeNull();
    expect(cache.size).toBe(0);
  });

  test("holds at most maxOrigins, and drops expired entries first, then the oldest", () => {
    const cache = new RobotsCache({ ttlMs: 1000, maxOrigins: 3 });
    cache.set("https://a.com", policy, 0);
    cache.set("https://b.com", policy, 500);
    cache.set("https://c.com", policy, 600);
    cache.set("https://d.com", policy, 1200);
    expect(cache.size).toBe(3);
    expect(cache.get("https://a.com", 1200)).toBeNull();
    cache.set("https://e.com", policy, 1300);
    expect(cache.size).toBe(3);
    expect(cache.get("https://b.com", 1300)).toBeNull();
    expect(cache.get("https://c.com", 1300)).toEqual(policy);
  });
});
