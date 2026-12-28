import { normalizePublicDocsPathname } from "@doxahq/contracts/docs-prerender";
import type { ValidationIssueCode } from "@doxahq/contracts/validation";
import { z } from "zod";
import {
  isRedirectLoop,
  REDIRECT_WILDCARD,
  withoutWildcard,
  type DocsRedirect,
} from "../redirects";

export const SITE_REDIRECT_LIMITS = {
  entries: 1000,
  pathCharacters: 512,
} as const;

const customIssue = (code: ValidationIssueCode, path: (string | number)[] = []) =>
  ({ code: "custom", path, params: { siteConfigCode: code } }) as const;

/** The stored form: decoded, without a trailing slash, with an optional final `/*`. */
function normalizeRedirectPath(
  value: string,
): { path: string } | { code: ValidationIssueCode } {
  const isWildcard = value.endsWith(REDIRECT_WILDCARD);
  const base = isWildcard ? withoutWildcard(value) || "/" : value;
  if (base.includes("*")) return { code: "invalid_redirect_wildcard" };
  try {
    const path = normalizePublicDocsPathname(base);
    // Decoding twice must change nothing, so a stored path always reads back.
    if (path.includes("//") || normalizePublicDocsPathname(path) !== path) {
      return { code: "invalid_redirect_path" };
    }
    if (!isWildcard) return { path };
    return { path: path === "/" ? REDIRECT_WILDCARD : path + REDIRECT_WILDCARD };
  } catch {
    return { code: "invalid_redirect_path" };
  }
}

const redirectPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(SITE_REDIRECT_LIMITS.pathCharacters)
  .transform((value, ctx) => {
    const result = normalizeRedirectPath(value);
    if ("path" in result) return result.path;
    ctx.addIssue(customIssue(result.code));
    return z.NEVER;
  });

const redirectSchema = z
  .object({ from: redirectPathSchema, to: redirectPathSchema })
  .strict()
  .superRefine(({ from, to }, ctx) => {
    if (to.endsWith(REDIRECT_WILDCARD) && !from.endsWith(REDIRECT_WILDCARD)) {
      ctx.addIssue(customIssue("invalid_redirect_wildcard", ["to"]));
    } else if (from === to) {
      ctx.addIssue(customIssue("redirect_to_itself", ["to"]));
    }
  });

/** The redirects of a docs site. A page always wins over a redirect. */
export const redirectsSchema = z
  .array(redirectSchema)
  .max(SITE_REDIRECT_LIMITS.entries)
  .superRefine((redirects: DocsRedirect[], ctx) => {
    const sources = new Set<string>();
    redirects.forEach(({ from }, index) => {
      if (sources.has(from)) {
        ctx.addIssue(customIssue("duplicate_redirect", [index, "from"]));
      } else if (isRedirectLoop(redirects, from)) {
        ctx.addIssue(customIssue("redirect_loop", [index, "to"]));
      }
      sources.add(from);
    });
  });
