import { SITE_READER_BATCH, type SiteFetcher, type SiteTextResult } from "../fetcher";
import { pageAddress, type SiteLocation } from "./addresses";
import { readMintlifyPage, type MintlifyPageResult } from "./manifest";

/**
 * The pages of one site read, by href. Each page is fetched once: the menu
 * discovery reads pages that the import then copies.
 */
export class PageCache {
  private readonly results = new Map<string, SiteTextResult | undefined>();
  private readonly parsed = new Map<string, MintlifyPageResult>();
  private readonly fetcher: SiteFetcher;
  private readonly location: SiteLocation;

  constructor(fetcher: SiteFetcher, location: SiteLocation) {
    this.fetcher = fetcher;
    this.location = location;
  }

  get size(): number {
    return this.results.size;
  }

  has(href: string): boolean {
    return this.results.has(href);
  }

  set(href: string, result: SiteTextResult, page?: MintlifyPageResult): void {
    this.results.set(href, result);
    if (page) this.parsed.set(href, page);
  }

  result(href: string): SiteTextResult | undefined {
    return this.results.get(href);
  }

  /** The Mintlify page of an href that answered, read once. */
  page(href: string): MintlifyPageResult | undefined {
    const result = this.results.get(href);
    if (!result?.ok) return undefined;
    let page = this.parsed.get(href);
    if (!page) {
      page = readMintlifyPage(result.body);
      this.parsed.set(href, page);
    }
    return page;
  }

  /** Fetches the hrefs that it does not have, in batches. False when the site blocked one: the read then stops. */
  async fetch(hrefs: readonly string[]): Promise<boolean> {
    const missing = [...new Set(hrefs)].filter((href) => !this.results.has(href));
    for (let at = 0; at < missing.length; at += SITE_READER_BATCH) {
      const batch = missing.slice(at, at + SITE_READER_BATCH);
      const answers = await this.fetcher.text(batch.map((href) => pageAddress(this.location, href)));
      for (const [index, href] of batch.entries()) {
        const answer = answers[index];
        if (answer && !answer.ok && answer.reason === "blocked") return false;
        this.results.set(href, answer);
      }
    }
    return true;
  }
}
