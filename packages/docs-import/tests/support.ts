import { DOCS_PAGE_SLUG_PATTERN } from "@doxahq/contracts";
import { docsImportReportSchema } from "@doxahq/contracts/docs-import";
import { parseRuntimeMdx } from "@doxahq/mdx-runtime";
import { expect } from "vitest";

import { convertDocs, type ConvertedNavNode, type ConvertedPage, type ConvertedSite } from "../src";

export type Files = Record<string, string>;

interface Options {
  images?: Record<string, number>;
  path?: string;
  otherFiles?: string[];
}

/** Converts a small repository, and checks what must be true for every site. */
export function convert(files: Files, { images = {}, path, otherFiles }: Options = {}): ConvertedSite {
  const result = convertDocs({ repository: "acme/handbook", path: path ?? null, files, images, otherFiles });
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  checkSite(result.site);
  return result.site;
}

function checkSite(site: ConvertedSite): void {
  expect(site.sections.filter((section) => section.slug === "default")).toHaveLength(1);
  const hrefs = site.pages.map((page) => page.href);
  expect(new Set(hrefs.map((href) => href.toLowerCase())).size).toBe(hrefs.length);
  for (const page of site.pages) {
    if (page.href !== "/") expect(page.href.slice(1)).toMatch(DOCS_PAGE_SLUG_PATTERN);
    expect(() => parseRuntimeMdx(page.content), page.href).not.toThrow();
    expect(parseRuntimeMdx(page.content).frontmatter.title).toBeTruthy();
  }
  for (const section of site.sections) for (const node of section.nodes) if ("href" in node) expect(hrefs).toContain(node.href);
  if (site.homePage) expect(hrefs).toContain(site.homePage);
  expect(site.oldUrls).toEqual([...new Set(site.oldUrls)].sort());
  expect(site.oldUrls.every((url) => url.startsWith("/"))).toBe(true);
  docsImportReportSchema.parse(site.report);
}

export function pageAt(site: ConvertedSite, href: string): ConvertedPage {
  const page = site.pages.find((candidate) => candidate.href === href);
  if (!page) throw new Error(`No page ${href}. Pages: ${site.pages.map((candidate) => candidate.href).join(", ")}`);
  return page;
}

/** The body of a page, without its frontmatter. */
export function bodyOf(site: ConvertedSite, href: string): string {
  return pageAt(site, href).content.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

export function sectionNodes(site: ConvertedSite, slug = "default"): ConvertedNavNode[] {
  return site.sections.find((section) => section.slug === slug)!.nodes;
}

/** The body of one GitBook page. */
export function gitbookBody(markdown: string, files: Files = {}, images: Record<string, number> = {}): string {
  return bodyOf(gitbookPage(markdown, files, images), "/guide");
}

export function gitbookPage(markdown: string, files: Files = {}, images: Record<string, number> = {}): ConvertedSite {
  const others = Object.keys(files).filter((path) => /^[\w/-]+\.md$/.test(path));
  const summary = ["# Table of contents", "", "* [Guide](guide.md)", ...others.map((path) => `* [${path}](${path})`)].join("\n");
  return convert({ "SUMMARY.md": summary, "guide.md": markdown, ...files }, { images });
}

/** The body of one Mintlify page. */
export function mintlifyBody(mdx: string, files: Files = {}, images: Record<string, number> = {}): string {
  return bodyOf(mintlifyPage(mdx, files, images), "/guide");
}

export function mintlifyPage(mdx: string, files: Files = {}, images: Record<string, number> = {}): ConvertedSite {
  return convert({ "docs.json": mintlifyConfig({ pages: ["guide"] }), "guide.mdx": mdx, ...files }, { images });
}

export function mintlifyConfig(navigation: unknown, rest: Record<string, unknown> = {}): string {
  return JSON.stringify({ name: "Acme", navigation, ...rest });
}
