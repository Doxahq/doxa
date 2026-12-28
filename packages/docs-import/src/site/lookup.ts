import { readyDocsImportToolNames, type DocsImportTool } from "@doxahq/contracts/docs-import";

import { readString } from "../text";
import type { SiteFetcher, SiteFetchError } from "./fetcher";
import { parseLlmsIndex } from "./gitbook/llms-index";
import { countListedPages, singleSpaceScope, siteScope, type SiteScope } from "./gitbook/site-scope";
import { readSpaceInfo, SpaceAddress } from "./gitbook/space-address";
import { readMintlifyPage } from "./mintlify/manifest";
import { countMintlifyPages } from "./mintlify/page-count";

/** What a pasted docs address is, before an import reads it. */
export type DocsSiteLookup =
  | { ok: true; tool: DocsImportTool; siteUrl: string; siteName: string | null; pageCount: number | null }
  | { ok: false; code: "docs_site_blocked" | "docs_site_unreadable" | "docs_tool_unsupported"; message: string };

/** Generator marks of the tools that Doxa does not import yet, for a clear answer. */
const SOON_TOOLS: readonly { name: string; generator: RegExp }[] = [
  { name: "Docusaurus", generator: /<meta name="generator" content="Docusaurus\b/i },
  { name: "MkDocs", generator: /<meta name="generator" content="mkdocs\b/i },
];
const GITBOOK_GENERATOR = /<meta name="generator" content="GitBook\b/i;

/**
 * Finds the tool, the name and the page count of a live docs site with two
 * requests: the page, then the sitemap (Mintlify) or `llms.txt` (GitBook).
 * All I/O goes through `fetcher`.
 */
export async function lookupDocsSite(startUrl: string, fetcher: SiteFetcher): Promise<DocsSiteLookup> {
  const host = hostOf(startUrl);
  const [page] = await fetcher.text([startUrl]);
  if (!page) return unreadable(host, "sent no answer");
  if (!page.ok) return fetchFailure(page, host);

  const mintlify = readMintlifyPage(page.body);
  if (mintlify.ok) {
    const name = readString(mintlify.page.docsConfig.name) ?? null;
    const pageCount = await countMintlifyPages(mintlify.page, page.finalUrl, fetcher);
    return { ok: true, tool: "mintlify", siteUrl: page.finalUrl, siteName: name, pageCount };
  }
  const pageUrl = new URL(page.finalUrl);
  const info = readSpaceInfo(page.body, pageUrl);
  if (info || GITBOOK_GENERATOR.test(page.body.slice(0, 200_000))) {
    const scope = info ? siteScope(info) : singleSpaceScope(new SpaceAddress(pageUrl.origin, "/"));
    return lookupGitbook(info?.space.url ?? scope.site.url, scope, fetcher);
  }
  const soon = SOON_TOOLS.find(({ generator }) => generator.test(page.body.slice(0, 200_000)));
  const message = soon
    ? `${host} is a ${soon.name} site. Doxa does not import ${soon.name} docs yet: choose it in the import dialog to hear when it is ready.`
    : `${host} is not a ${readyDocsImportToolNames().replace(" and ", " or ")} site. Doxa imports docs from these tools.`;
  return { ok: false, code: "docs_tool_unsupported", message };
}

/** The import reads every site section, so the count is that of all sections, from the index of the site. */
async function lookupGitbook(siteUrl: string, scope: SiteScope, fetcher: SiteFetcher): Promise<DocsSiteLookup> {
  const [index] = await fetcher.text([scope.site.file("llms.txt")]);
  if (index && !index.ok && (index.reason === "blocked" || index.reason === "robots")) return fetchFailure(index, new URL(scope.site.url).host);
  if (!index?.ok) return { ok: true, tool: "gitbook", siteUrl, siteName: null, pageCount: null };
  const parsed = parseLlmsIndex(index.body, index.finalUrl);
  return { ok: true, tool: "gitbook", siteUrl, siteName: parsed.title, pageCount: countListedPages(parsed, scope) };
}

function fetchFailure(failure: SiteFetchError, host: string): DocsSiteLookup {
  if (failure.reason === "blocked" || failure.reason === "robots") {
    return {
      ok: false,
      code: "docs_site_blocked",
      message: `${host} did not let Doxa read it. If you own the site, allow DoxaImporter in its bot settings, or paste the GitHub link of the docs.`,
    };
  }
  return unreadable(host, failure.reason === "not_found" ? "has no page at this address" : "does not open for Doxa");
}

function unreadable(host: string, problem: string): DocsSiteLookup {
  return { ok: false, code: "docs_site_unreadable", message: `${host} ${problem}. Check the address, or paste the GitHub link of the docs.` };
}

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).host : url;
}

