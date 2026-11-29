import { headingsByAnchor, readAnchor } from "./anchors";
import type { DocsChatPage, DocsChatPageHeading } from "./content";
import { normalizePagePath } from "./page-path";

interface EvidencePage {
  title: string;
  /** The page's headings by anchor. Absent until the server reads the page. */
  headings?: ReadonlyMap<string, DocsChatPageHeading>;
}

/**
 * The pages that the model found while it answered one question: search hits
 * and pages it read. Only these can be cited, and a citation keeps its anchor
 * only when the page that the server read has that heading.
 */
export class DocsChatEvidence {
  private readonly pages = new Map<string, EvidencePage>();

  /** A page that a search found. */
  add(href: string, title: string): void {
    const path = pathOf(href);
    if (!path) return;
    this.pages.set(path, { ...this.pages.get(path), title });
  }

  /** A page that the server read: its title and the headings of the rendered page. */
  addPage(page: DocsChatPage): void {
    const path = pathOf(page.href);
    if (path) this.pages.set(path, { title: page.title, headings: headingsByAnchor(page.headings) });
  }

  /** The page's title, or undefined when the model did not find the page. */
  titleFor(path: string): string | undefined {
    return this.pages.get(path)?.title;
  }

  /** True when the model found the page, but the server has not read its headings yet. */
  needsHeadings(path: string): boolean {
    const page = this.pages.get(path);
    return page !== undefined && page.headings === undefined;
  }

  /**
   * The id on the rendered page of the heading that `anchor` names, or null:
   * the server did not read the page, or the page has no such heading.
   */
  headingId(path: string, anchor: string): string | null {
    const key = readAnchor(anchor);
    if (key === null) return null;
    return this.pages.get(path)?.headings?.get(key)?.id ?? null;
  }

  get size(): number {
    return this.pages.size;
  }
}

function pathOf(href: string): string | null {
  return normalizePagePath(href.split("#", 1)[0] ?? "");
}
