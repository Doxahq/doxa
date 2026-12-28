import type { JsonObject } from "@doxahq/contracts/docs-prerender";
import { normalizeHref } from "@doxahq/docs-engine";
import {
  redirectsSchema,
  SITE_CONFIG_LIMITS,
  type DocsRedirect,
} from "@doxahq/site-config";
import type { PageHrefMove } from "../../repositories/generation-review-records";

interface PageRedirectsInput {
  /** The site config of the branch, as stored. */
  config: JsonObject;
  /** The pages that this edit moved. */
  moves: readonly PageHrefMove[];
  /** The hrefs of the branch after the edit. */
  pageHrefs: readonly string[];
  /** The hrefs of the published version. Nobody has a link to any other page. */
  publishedHrefs: readonly string[];
}

/**
 * The redirects of a site after pages moved, or null when nothing changes:
 *
 * - a redirect to a moved page leads to its new path;
 * - the old path of a published page gets a redirect;
 * - a redirect from a path that is a page again goes away.
 *
 * A list that a save would refuse, for example a full one, drops the new
 * entries first: a page move must never fail because of its redirect.
 */
export function redirectsAfterPageMoves(
  input: PageRedirectsInput,
): DocsRedirect[] | null {
  const stored = redirectsSchema.safeParse(input.config.redirects ?? []);
  if (!stored.success) return null;
  const pages = new Set(input.pageHrefs.map(normalizeHref));
  const published = new Set(input.publishedHrefs.map(normalizeHref));
  const targets = new Map(input.moves.map(({ from, to }) => [from, to]));

  const kept = stored.data
    .map(({ from, to }) => ({ from, to: targets.get(to) ?? to }))
    .filter(({ from, to }) => !pages.has(from) && from !== to);
  const sources = new Set(kept.map(({ from }) => from));
  // The site root always shows a page, so a redirect from it has no effect.
  const added = input.moves.filter(
    ({ from }) =>
      from !== "/" &&
      published.has(from) &&
      !pages.has(from) &&
      !sources.has(from),
  );

  const next = [[...kept, ...added], kept].find((redirects) =>
    canStore(input.config, redirects),
  );
  return next && !isSameList(next, stored.data) ? next : null;
}

function canStore(
  config: JsonObject,
  redirects: DocsRedirect[],
): boolean {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ ...config, redirects }),
  ).byteLength;
  return (
    bytes <= SITE_CONFIG_LIMITS.configBytes &&
    redirectsSchema.safeParse(redirects).success
  );
}

function isSameList(
  left: readonly DocsRedirect[],
  right: readonly DocsRedirect[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      ({ from, to }, index) =>
        from === right[index]?.from && to === right[index].to,
    )
  );
}
