import type { SiteFetcher, SiteFetchFailure, SiteTextResult } from "../src/site";

/** A page of the fake site: its text, a failure, or a redirect to another address of the site. */
export type FakePage = string | { fail: SiteFetchFailure } | { redirect: string };

/** A `SiteFetcher` over fixed pages, which records each batch that it gets. */
export class FakeSiteFetcher implements SiteFetcher {
  readonly batches: string[][] = [];
  private readonly pages: Readonly<Record<string, FakePage>>;

  constructor(pages: Readonly<Record<string, FakePage>>) {
    this.pages = pages;
  }

  get requested(): string[] {
    return this.batches.flat();
  }

  async text(urls: readonly string[]): Promise<SiteTextResult[]> {
    this.batches.push([...urls]);
    return urls.map((url) => this.answer(url, url));
  }

  async bytes(): Promise<never> {
    throw new Error("The GitBook reader does not download images.");
  }

  private answer(url: string, finalUrl: string): SiteTextResult {
    const page = this.pages[finalUrl];
    if (page === undefined) return { ok: false, url, status: 404, reason: "not_found" };
    if (typeof page === "string") return { ok: true, url, finalUrl, contentType: "text/markdown", body: page };
    if ("fail" in page) return { ok: false, url, status: page.fail === "blocked" ? 403 : null, reason: page.fail };
    return this.answer(url, page.redirect);
  }
}
