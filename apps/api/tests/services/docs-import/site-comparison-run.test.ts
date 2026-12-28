import type { DocsImportComparison } from "@doxahq/contracts/docs-import";
import { comparePages } from "@doxahq/docs-import/compare";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LivePage } from "../../../src/services/docs-import/live-page-fetch";

const mocks = vi.hoisted(() => ({
  imports: { find: vi.fn(), shareComparison: vi.fn(), beginComparison: vi.fn(), saveComparison: vi.fn(), findVersionFiles: vi.fn() },
  readLiveSite: vi.fn(),
  readVersionContent: vi.fn(),
}));
vi.mock("../../../src/repositories/docs-imports", () => ({ DocsImportsRepository: vi.fn(() => mocks.imports) }));
vi.mock("../../../src/services/docs-import/live-site", () => ({
  readLiveSite: mocks.readLiveSite,
  readVersionContent: mocks.readVersionContent,
}));
const { SiteComparisonRun } = await import("../../../src/services/docs-import/site-comparison-run");

const html = (title: string, text: string) =>
  `<main id="gitbook-main-content"><div><header><h1>${title}</h1></header><div><p>${text}</p></div></div></main>`;
const mdx = (title: string, text: string) => `---\ntitle: ${title}\n---\n\n${text}\n`;
const row = { id: "import-1", kind: "project", status: "ready", projectId: "project-1", projectSlug: "acme", versionId: "version-1", comparison: null };

let saved: DocsImportComparison[];
let time: number;

/** `live` holds the pages by their full address. */
function run(options: { row?: object; pages: Record<string, string>; redirects?: { from: string; to: string }[]; live: Record<string, string | number | null>; compare?: typeof comparePages }) {
  mocks.imports.find.mockResolvedValue({ ...row, sourceSiteUrl: "https://acme.com/docs/one", ...options.row });
  const content = {
    pages: Object.entries(options.pages).map(([href, text]) => ({ href, title: href, content: mdx(href.slice(1) || "home", text) })),
    siteConfig: { redirects: options.redirects },
  };
  mocks.readLiveSite.mockResolvedValue({ content });
  mocks.readVersionContent.mockResolvedValue(content);
  const fetchPage = vi.fn(async (url: string): Promise<LivePage> => {
    const page = options.live[url];
    return typeof page === "string" ? { ok: true, url, body: page } : { ok: false, status: page === undefined ? 404 : page };
  });
  const compare = options.compare ?? comparePages;
  const comparer = { compare: async (input: Parameters<typeof comparePages>[0]) => compare(input) };
  return { fetchPage, done: new SiteComparisonRun({} as never, { fetchPage, comparer, now: () => new Date(time) }).run("import-1") };
}
const last = () => saved.at(-1)!;

beforeEach(() => {
  saved = [];
  time = Date.parse("2026-12-25T10:00:00.000Z");
  for (const mock of Object.values(mocks.imports)) mock.mockReset();
  mocks.imports.beginComparison.mockResolvedValue(true);
  mocks.imports.saveComparison.mockImplementation(async (_row: unknown, comparison: DocsImportComparison) => {
    saved.push(structuredClone(comparison));
    return true;
  });
});

describe("SiteComparisonRun", () => {
  it("counts the pages that match, and names each difference", async () => {
    const { done } = run({
      pages: { "/": "Hello", "/one": "Same", "/two": "Doxa text", "/gone": "x", "/slow": "x" },
      redirects: [{ from: "/old", to: "/one" }],
      live: {
        "https://acme.com/docs": html("home", "Hello"),
        "https://acme.com/docs/one": html("one", "Same"),
        "https://acme.com/docs/two": html("two", "Live text"),
        "https://acme.com/docs/slow": null,
        "https://acme.com/docs/sitemap.xml": "<loc>https://acme.com/docs/one</loc><loc>https://acme.com/docs/old</loc><loc>https://acme.com/docs/new</loc><loc>https://acme.com/blog</loc>",
      },
    });
    await done;
    expect(last()).toMatchObject({
      status: "ready",
      siteUrl: "https://acme.com/docs",
      startedAt: "2026-12-25T10:00:00.000Z",
      finishedAt: "2026-12-25T10:00:00.000Z",
      pageCount: 5, matched: 2, different: 1, unreadable: 2,
      message: null,
      onlyLive: { count: 1, urls: ["https://acme.com/docs/new"] },
    });
    expect(last().pages).toEqual([
      {
        href: "/two",
        liveUrl: "https://acme.com/docs/two",
        differenceCount: 2,
        differences: [{ kind: "text", side: "live", detail: "Live text" }, { kind: "text", side: "doxa", detail: "Doxa text" }],
      },
    ]);
    expect(last().unreadablePages).toEqual([
      { href: "/gone", liveUrl: "https://acme.com/docs/gone", reason: "not_found" },
      { href: "/slow", liveUrl: "https://acme.com/docs/slow", reason: "no_answer" },
    ]);
  });

  it("shows its progress, and stops when a person started another comparison", async () => {
    const pages = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`/p${index}`, "x"]));
    const live = Object.fromEntries(Object.keys(pages).map((href) => [`https://acme.com${href}`, html(href.slice(1), "x")]));
    const full = run({ row: { sourceSiteUrl: "https://acme.com/p3" }, pages, live });
    await full.done;
    expect(saved.map(({ status, matched }) => `${status} ${matched}`)).toEqual(["running 0", "running 16", "running 32", "running 40", "ready 40"]);

    saved = [];
    mocks.imports.saveComparison.mockImplementation(async (_row: unknown, comparison: DocsImportComparison) => saved.push(structuredClone(comparison)) < 2);
    await run({ row: { sourceSiteUrl: "https://acme.com/p3" }, pages, live }).done;
    expect(saved).toHaveLength(2);
  });

  it("reads the staged version of a preview, and only its first pages", async () => {
    const pages = Object.fromEntries(Array.from({ length: 230 }, (_, index) => [`/p${index}`, "x"]));
    mocks.imports.findVersionFiles.mockResolvedValue({ artifactPrefix: "sites/s/versions/v" });
    const live = Object.fromEntries(Object.keys(pages).map((href) => [`https://docs.acme.com${href}`, html(href.slice(1), "x")]));
    await run({ row: { kind: "preview", sourceSiteUrl: "https://docs.acme.com/" }, pages, live }).done;
    expect(mocks.readVersionContent).toHaveBeenCalledWith({}, { artifactPrefix: "sites/s/versions/v", projectName: "acme" });
    expect(last()).toMatchObject({ status: "ready", pageCount: 230, matched: 200, message: expect.stringContaining("first 200 pages") });
  });

  it("stops with a part of the pages when the live site is slow", async () => {
    const pages = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`/p${index}`, "x"]));
    const live = Object.fromEntries(Object.keys(pages).map((href) => [`https://acme.com${href}`, html(href.slice(1), "x")]));
    await run({
      row: { sourceSiteUrl: "https://acme.com" }, pages, live,
      compare: (input) => { time += 10 * 60_000; return comparePages(input); },
    }).done;
    expect(last()).toMatchObject({ status: "ready", pageCount: 40, matched: 16, message: expect.stringContaining("slowly") });
  });

  it.each<[string, Record<string, string | null>, string]>([
    ["another address", {}, "found none of these pages at acme.com"],
    ["a site that does not answer", Object.fromEntries(["", "/docs", "/docs/one"].map((base) => [`https://acme.com${base}/one`, null])), "acme.com did not answer"],
    ["a site with another design", { "https://acme.com/docs/one": "<main>My Doxa site</main>" }, "does not show GitBook or Mintlify pages"],
  ])("explains %s", async (_name, live, text) => {
    await run({ pages: { "/one": "x" }, live }).done;
    expect(last()).toMatchObject({ status: "failed", message: expect.stringContaining(text), finishedAt: expect.any(String) });
  });

  it("gives large pages to the comparer in parts, and keeps their order", async () => {
    const filler = `<!--${"x".repeat(9 * 1024 * 1024)}-->`;
    const parts: number[] = [];
    const { done } = run({
      pages: { "/one": "Same", "/two": "Doxa text", "/three": "Same" },
      live: {
        "https://acme.com/docs/one": html("one", "Same") + filler,
        "https://acme.com/docs/two": html("two", "Live text") + filler,
        "https://acme.com/docs/three": html("three", "Same"),
      },
      compare: (input) => { parts.push(input.pages.length); return comparePages({ ...input, pages: input.pages.map((page) => ({ ...page, html: page.html.replace(filler, "") })) }); },
    });
    await done;
    // The first two parts look for the address.
    expect(parts).toEqual([1, 2, 1, 2]);
    expect(last()).toMatchObject({ status: "ready", matched: 2, different: 1, pages: [{ href: "/two" }] });
  });

  it("counts the pages of a broken step as not readable, and goes on", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pages = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`/p${index}`, "x"]));
    const live = Object.fromEntries(Object.keys(pages).map((href) => [`https://acme.com${href}`, html(href.slice(1), "x")]));
    let calls = 0;
    await run({
      row: { sourceSiteUrl: "https://acme.com" }, pages, live,
      compare: (input) => { if (++calls === 2) throw new Error("out of memory"); return comparePages(input); },
    }).done;
    expect(last()).toMatchObject({ status: "ready", matched: 4, unreadable: 16 });
    log.mockRestore();
  });

  it("never shows the text of an unknown error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { done } = run({ pages: {}, live: {} });
    mocks.readLiveSite.mockRejectedValue(new Error("ENOENT /srv/secret"));
    await done;
    expect(last().status).toBe("failed");
    expect(last().message).not.toContain("secret");
    log.mockRestore();
  });

  it.each([
    ["an import from a GitHub link", { sourceSiteUrl: null }],
    ["an import that did not finish", { status: "running" }],
    ["a comparison that exists", { comparison: { status: "ready" } }],
  ])("does nothing for %s", async (_name, other) => {
    const { fetchPage, done } = run({ row: other, pages: { "/one": "x" }, live: {} });
    await done;
    expect(mocks.imports.beginComparison).not.toHaveBeenCalled();
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it.each([
    ["leaves a comparison that another process took", () => mocks.imports.beginComparison.mockResolvedValue(false)],
    ["takes over the comparison of the same preview", () => mocks.imports.shareComparison.mockResolvedValue(true)],
  ])("%s", async (_name, prepare) => {
    prepare();
    const { fetchPage, done } = run({ pages: { "/one": "x" }, live: {} });
    await done;
    expect(fetchPage).not.toHaveBeenCalled();
  });
});
