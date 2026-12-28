import { describe, expect, it } from "vitest";

import { lookupDocsSite } from "../src/site";
import { FakeSiteFetcher } from "./gitbook-fake-fetcher";

const SITE = "https://docs.example.com/guide/";

/** GitBook page data with a list of two site sections and one other language. */
function html(spaceBasePath: string): string {
  const section = (title: string, url: string) => `{"id":"sitesc_${title}","title":"${title}","icon":"book","object":"site-section","url":"${url}"}`;
  const data = [
    `{"linker":{"urlMode":"url-host","siteHost":"docs.example.com","siteBasePath":"/guide/","spaceBasePath":"${spaceBasePath}"},"spaces":{"a":{"spaceURL":"${SITE}","breadcrumbs":[]},"b":{"spaceURL":"${SITE}fr/","breadcrumbs":[{"icon":"x","label":"Français"}]},"c":{"spaceURL":"${SITE}api/","breadcrumbs":[]}}}`,
    `{"sections":{"list":[${section("Docs", "/guide")},${section("API", "/guide/api")}],"current":${section("Docs", "/guide")}}}`,
  ].map((part) => `<script>self.__next_f.push([1,"${part.replace(/"/g, '\\"')}"])</script>`);
  return `<html><head><meta name="generator" content="GitBook (1)"/></head><body>${data.join("")}</body></html>`;
}

const index = (api: string) => `# Acme

## Docs

- [Home](${SITE}readme.md)
- [Start](${SITE}start/llms.txt)
  - [Install](${SITE}start/install.md)
- [Accueil](${SITE}fr/readme.md)

## API

${api}
`;

describe("Looking up a GitBook site", () => {
  it("counts the pages of every section and leaves the other languages out, with two requests", async () => {
    const fetcher = new FakeSiteFetcher({
      [`${SITE}api/keys`]: html("/guide/api/"),
      [`${SITE}llms.txt`]: index(`- [API](${SITE}api/readme.md)\n- [Keys](${SITE}api/keys.md)`),
    });
    expect(await lookupDocsSite(`${SITE}api/keys`, fetcher)).toEqual({ ok: true, tool: "gitbook", siteUrl: `${SITE}api/`, siteName: "Acme", pageCount: 4 });
    expect(fetcher.requested).toEqual([`${SITE}api/keys`, `${SITE}llms.txt`]);
  });

  it("gives no count when a section lists only its own index", async () => {
    const fetcher = new FakeSiteFetcher({
      [`${SITE}start`]: html("/guide/"),
      [`${SITE}llms.txt`]: index(`- [API](${SITE}api/llms.txt)`),
    });
    expect(await lookupDocsSite(`${SITE}start`, fetcher)).toMatchObject({ ok: true, pageCount: null });
  });
});
