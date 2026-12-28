import type { SiteBytesResult, SiteFetcher, SiteFetchFailure, SiteTextResult } from "@doxahq/docs-import/site";

export type FakeAnswer = string | { body: string; finalUrl: string } | { fail: SiteFetchFailure; status?: number };

/** A `SiteFetcher` that answers from a table and records each address. A missing address answers 404. */
export function fakeSiteFetcher(
  pages: Readonly<Record<string, FakeAnswer>>,
  files: Readonly<Record<string, Uint8Array>> = {},
): SiteFetcher & { textCalls: string[][]; bytesCalls: string[][] } {
  const textCalls: string[][] = [];
  const bytesCalls: string[][] = [];
  return {
    textCalls,
    bytesCalls,
    async text(urls) {
      textCalls.push([...urls]);
      return urls.map((url): SiteTextResult => {
        const answer = pages[url];
        if (answer === undefined) return { ok: false, url, status: 404, reason: "not_found" };
        if (typeof answer === "string") return { ok: true, url, finalUrl: url, contentType: "text/html", body: answer };
        if ("fail" in answer) return { ok: false, url, status: answer.status ?? null, reason: answer.fail };
        return { ok: true, url, finalUrl: answer.finalUrl, contentType: "text/html", body: answer.body };
      });
    },
    async bytes(urls) {
      bytesCalls.push([...urls]);
      return urls.map((url): SiteBytesResult => {
        const bytes = files[url];
        return bytes ? { ok: true, url, finalUrl: url, contentType: null, bytes } : { ok: false, url, status: 404, reason: "not_found" };
      });
    },
  };
}

/** A Mintlify page with the two data templates that the reader uses. */
export function mintlifyPage(input: { href: string; name?: string; pages?: string[] }): string {
  const manifest = {
    page: { pageMetadata: { title: "Start", href: input.href }, pageType: "default" },
    nav: { tabs: [{ tab: "Guides", groups: [{ group: "Start", pages: (input.pages ?? [input.href]).map((href) => ({ title: href, href })) }] }] },
  };
  const config = { docsConfig: input.name ? { name: input.name } : {} };
  return `<html><template data-mint="manifest">${JSON.stringify(manifest)}</template><template id="mint-config" data-mint="config">${JSON.stringify(config)}</template></html>`;
}
