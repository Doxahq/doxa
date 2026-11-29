import type { DocsChatContent, DocsChatPageHeading, DocsChatSearchHit } from "@doxahq/docs-chat";
import { normalizeHref } from "@doxahq/docs-engine";
import type { SearchReader } from "@doxahq/docs-search/providers";
import { parseRuntimeMdx, runtimeMdxHeadings } from "@doxahq/mdx-runtime";

import type { DocsContentStore } from "../docs-content/store";
import type { DocsChatSiteContext } from "./site-context";

/** One search must answer within this time, or the chat goes on without it. */
const SEARCH_TIMEOUT_MS = 5_000;

/**
 * The chat's view of one site's live version: Typesense search over the
 * site's chat index, and page reads from the version's artifacts. Both read
 * only what the resolved site owns: the index key and the artifact prefix
 * come from the database row, never from the model or the reader.
 */
export function createDocsChatContent(deps: {
  context: DocsChatSiteContext;
  reader: SearchReader;
  indexKey: string;
  store: Pick<DocsContentStore, "read">;
}): DocsChatContent {
  const { context, reader, indexKey, store } = deps;
  return {
    async search(query, limit, signal) {
      const results = await reader.search({
        indexKey,
        query,
        limit,
        profile: "chat",
        signal: AbortSignal.any([signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]),
      });
      // While a new version's index builds, the chat searches the previous
      // index: a page the live version no longer has is never a hit.
      return results
        .filter((result) => context.pages.has(normalizeHref(result.slug)))
        .map(
          (result): DocsChatSearchHit => ({
            href: result.slug,
            title: result.title,
            snippet: result.snippetLine,
            ...(result.snippetAnchor ? { anchor: result.snippetAnchor } : {}),
            ...(result.breadcrumb.length ? { breadcrumb: result.breadcrumb } : {}),
          }),
        );
    },
    async readPage(href) {
      const path = normalizeHref(href);
      const page = context.pages.get(path);
      if (!page) return null;
      const content = await store.read(`${context.live.artifactPrefix}/${page.sourcePath}`);
      return content === null ? null : { href: path, title: page.title, content, headings: renderedHeadings(content) };
    },
  };
}

/**
 * The headings of the rendered page, with the ids that the renderer gives
 * them: the same parser, so a chat link to a section always finds it. A page
 * that does not parse has none, and its citations link to the page itself.
 */
export function renderedHeadings(source: string): DocsChatPageHeading[] {
  try {
    return runtimeMdxHeadings(parseRuntimeMdx(source).nodes, { minLevel: 1, maxLevel: 6 }).map((heading) => ({
      id: heading.href.slice(1),
      text: heading.text,
    }));
  } catch {
    return [];
  }
}
