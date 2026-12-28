import { readFileSync } from "node:fs";

import type { SiteFetcher, SiteTextResult } from "../src/site";

const FIXTURE = new URL("./fixtures/mintlify-coderone/", import.meta.url);

export interface FakePage {
  pageMetadata: Record<string, unknown>;
  compiledSource?: string;
  originalFileLocation?: string;
  pageType?: string;
  /** The reference data of an API page: its spec file and the description of its operation. */
  openApi?: { file?: string; description?: string };
}

export interface FakeSite {
  nav: Record<string, unknown>;
  docsConfig?: Record<string, unknown>;
  manifestBasePath?: string;
  deploymentBasePath?: string;
  /** The origin of `<link rel="canonical">`, when the site names one: `https://acme.mintlify.dev`. */
  canonicalOrigin?: string;
}

/** A Mintlify page as the site sends it: the two JSON templates in the HTML, with `<` escaped as Mintlify does. */
export function mintlifyHtml(page: FakePage, site: FakeSite): string {
  const manifest = {
    page: {
      pageMetadata: page.pageMetadata,
      pageType: page.pageType ?? "default",
      mdx: page.compiledSource === undefined ? null : { mdxSource: { compiledSource: page.compiledSource, frontmatter: {}, scope: {} } },
      ...(page.originalFileLocation ? { originalFileLocation: page.originalFileLocation } : {}),
      ...(page.openApi ? { openApiReferenceData: { operation: { method: "get", description: page.openApi.description }, originalFileLocation: page.openApi.file } } : {}),
    },
    nav: site.nav,
    basePath: site.manifestBasePath ?? "",
  };
  const config = { docsConfig: site.docsConfig ?? { name: "Acme" }, deployment: { basePath: site.deploymentBasePath ?? "" } };
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  const href = typeof page.pageMetadata.href === "string" ? page.pageMetadata.href : "";
  const canonical = site.canonicalOrigin ? `<link data-mint-head rel="canonical" href="${site.canonicalOrigin}${site.deploymentBasePath ?? ""}${href}">` : "";
  return [
    `<!DOCTYPE html><html><head><title>x</title>${canonical}</head><body><div id="root"></div>`,
    `<template id="mint-config" data-mint="config">${json(config)}</template>`,
    `<template data-mint="manifest">${json(manifest)}</template>`,
    "</body></html>",
  ].join("");
}

/** A compiled page with one paragraph, as Mintlify writes it. */
export function compiledParagraph(text: string): string {
  return [
    '"use strict";const{Fragment:_Fragment,jsx:_jsx,jsxs:_jsxs}=arguments[0];const{useMDXComponents:_provideComponents}=arguments[0];',
    "function _createMdxContent(props){const _components={p:`p`,..._provideComponents(),...props.components};",
    `return _jsx(_components.p,{children:${JSON.stringify(text)}})}`,
    "return{default:_createMdxContent};",
  ].join("");
}

export interface RecordingFetcher extends SiteFetcher {
  /** The addresses of each `text` call. */
  calls: string[][];
}

/** A site in memory. An address without a page answers `not_found`, unless `answers` names another result. */
export function fakeFetcher(pages: ReadonlyMap<string, string>, answers: ReadonlyMap<string, SiteTextResult> = new Map()): RecordingFetcher {
  const calls: string[][] = [];
  return {
    calls,
    async text(urls) {
      calls.push([...urls]);
      return urls.map((url): SiteTextResult => {
        const answer = answers.get(url);
        if (answer) return answer;
        const body = pages.get(url);
        return body === undefined ? { ok: false, url, status: 404, reason: "not_found" } : { ok: true, url, finalUrl: url, contentType: "text/html", body };
      });
    },
    async bytes() {
      return [];
    },
  };
}

interface FixtureFile {
  pages: Record<string, { compiled: string; pageMetadata: Record<string, unknown>; originalFileLocation: string }>;
  nav: Record<string, unknown>;
  docsConfig: Record<string, unknown>;
  manifestBasePath: string;
  deploymentBasePath: string;
}

export function readFixture(path: string): string {
  return readFileSync(new URL(path, FIXTURE), "utf8");
}

/** The live pages of the test site coderone.mintlify.site/docs (five pages), by address. */
export function coderoneSite(): Map<string, string> {
  const fixture: FixtureFile = JSON.parse(readFixture("site.json"));
  const site: FakeSite = { nav: fixture.nav, docsConfig: fixture.docsConfig, manifestBasePath: fixture.manifestBasePath, deploymentBasePath: fixture.deploymentBasePath };
  const pages = new Map<string, string>();
  for (const [href, page] of Object.entries(fixture.pages)) {
    const html = mintlifyHtml({ pageMetadata: page.pageMetadata, compiledSource: readFixture(`compiled/${page.compiled}`), originalFileLocation: page.originalFileLocation }, site);
    pages.set(`https://coderone.mintlify.site/docs${href}`, html);
  }
  return pages;
}

/** The repository files of the same five pages, from github.com/ipenywis/docs. */
export function coderoneRepository(): Record<string, string> {
  const paths = ["docs.json", "quickstart.mdx", "navigation.mdx", "essentials/markdown.mdx", "essentials/code.mdx", "essentials/images.mdx"];
  return Object.fromEntries(paths.map((path) => [path, readFixture(`repo/${path}`)]));
}
