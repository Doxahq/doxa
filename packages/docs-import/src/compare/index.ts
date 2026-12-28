import type { DocsImportDifference } from "@doxahq/contracts/docs-import";
import { findDifferences } from "./differences";
import { readDoxaPage } from "./doxa-page";
import { readLivePage } from "./live-page";
import type { SiteAddress } from "./site-address";


export interface ComparePagesInput {
  site: SiteAddress;
  /** Redirects of the new site, by their old path. */
  redirects: Record<string, string>;
  pages: {
    /** The address that answered, after its redirects. */
    liveUrl: string;
    html: string;
    /** The page on the new site, as MDX. */
    source: string;
  }[];
}

/** One answer for each page, in order. Null for a live page that is no page of the two docs tools. */
export type ComparePagesResult = (DocsImportDifference[] | null)[];

/** Compares the content of live pages with their Doxa pages. Pure: no network and no file system. */
export function comparePages({ site, redirects, pages }: ComparePagesInput): ComparePagesResult {
  const resolve = (target: string): string => (Object.hasOwn(redirects, target) ? redirects[target]! : target);
  return pages.map(({ liveUrl, html, source }) => {
    try {
      const page = { url: liveUrl, site };
      const live = readLivePage(html, page);
      return live && findDifferences(live, readDoxaPage(source, page), { resolve });
    } catch {
      // A page that no parser can read, for example one with 100,000 nested elements.
      return null;
    }
  });
}
