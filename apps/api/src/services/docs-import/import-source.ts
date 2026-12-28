import {
  parseDocsImportLink,
  parseDocsSiteLink,
  type DocsImportLookupDto,
  type DocsImportSource,
  type DocsImportTool,
} from "@doxahq/contracts/docs-import";
import { lookupDocsSite, type SiteFetcher } from "@doxahq/docs-import/site";
import { DocsImportError } from "./errors";
import { LookupLimiter } from "./lookup-limiter";

/** Where an import reads its files. */
export type ImportSource =
  | ({ kind: "repository" } & DocsImportSource)
  | {
      kind: "site";
      tool: DocsImportTool;
      /** The start of the docs on the live site. */
      siteUrl: string;
      siteName: string | null;
      pageCount: number | null;
      /** `host/path` in lowercase: the same docs give the same key, so a preview is used again. */
      key: string;
    };

/** Each lookup opens another site, so a visitor can make only a few in a while. */
const lookups = new LookupLimiter({ perClient: 40, windowMs: 10 * 60_000, maxActive: 10 });

/**
 * What a pasted link points to. A GitHub link names a repository. For the
 * address of a live docs site, Doxa reads the site itself through the site
 * reader Worker, with no GitHub step.
 */
export async function resolveImportSource(
  link: string,
  options: {
    /** Who asks. It limits how often Doxa opens other sites for one visitor. */
    client: string;
    fetcher: SiteFetcher;
  },
): Promise<ImportSource> {
  const repository = parseDocsImportLink(link);
  if (repository) return { kind: "repository", ...repository };
  const startUrl = parseDocsSiteLink(link);
  if (!startUrl) throw new DocsImportError("repository_not_found");

  const found = await lookups.run(options.client, () => lookupDocsSite(startUrl, options.fetcher));
  if (!found) {
    throw new DocsImportError("preview_limit_reached", "Doxa opened many docs sites for you just now. Wait a few minutes, or paste the GitHub link of the docs.");
  }
  if (!found.ok) throw new DocsImportError(found.code, found.message);
  const { tool, siteUrl, siteName, pageCount } = found;
  return { kind: "site", tool, siteUrl, siteName, pageCount, key: siteKey(siteUrl) };
}

/** The answer of `POST /imports/lookup`. */
export function toLookupDto(source: ImportSource): DocsImportLookupDto {
  if (source.kind === "repository") return { kind: "repository", repository: source.repository, ref: source.ref, path: source.path };
  const { tool, siteUrl, siteName, pageCount } = source;
  return { kind: "site", tool, siteUrl, siteName, pageCount };
}

function siteKey(siteUrl: string): string {
  const { host, pathname } = new URL(siteUrl);
  return `${host}${pathname.replace(/\/+$/, "")}`.toLowerCase();
}
