import { describe, expect, test } from "vitest";
import type { DocsContentEdit } from "@doxahq/contracts";
import { siteIdSchema, versionIdSchema } from "@doxahq/contracts/docs-branches";
import { buildArtifactPrefix } from "@doxahq/docs-engine";
import { SITE_REDIRECT_LIMITS } from "@doxahq/site-config";
import { redirectsAfterPageMoves } from "../../src/services/docs-branches/page-redirects";
import { DocsContentService } from "../../src/services/docs-content/service";
import { freePlanEntitlements } from "../../src/services/free-plan-entitlements";
import { InMemoryDocsBranchStore } from "../support/in-memory-docs-branches";
import { createInMemoryDocsContentStore } from "../support/in-memory-docs-content-store";

const projectId = "22222222-2222-4222-8222-222222222222";
const siteId = "33333333-3333-4333-8333-333333333333";
const versionId = "44444444-4444-4444-8444-444444444444";
const prefix = buildArtifactPrefix(siteId, versionId);
const actor = {
  userId: "11111111-1111-4111-8111-111111111111",
  origin: "editor",
} as const;

const PAGES = [
  { href: "/", title: "Home" },
  { href: "/guide", title: "Guide" },
  { href: "/faq", title: "FAQ" },
];

function fixture() {
  const objects = new Map<string, string>([
    [
      `${prefix}/manifest.json`,
      JSON.stringify({
        siteId,
        versionId,
        projectSlug: "example",
        generatedAt: "2026-09-24T00:00:00.000Z",
        pages: PAGES.map((page) => ({
          ...page,
          sourcePath: `source${page.href === "/" ? "" : page.href}/index.mdx`,
        })),
      }),
    ],
    ...PAGES.map(({ href, title }): [string, string] => [
      `${prefix}/source${href === "/" ? "" : href}/index.mdx`,
      `---\ntitle: ${title}\n---\n\n# ${title}\n`,
    ]),
    [
      `${prefix}/settings/sections.json`,
      JSON.stringify([
        { slug: "default", label: "Docs", default: true },
        { slug: "api", label: "API" },
      ]),
    ],
    [
      `${prefix}/settings/documents.json`,
      JSON.stringify(PAGES.map(({ href, title }) => ({ title, href }))),
    ],
    [`${prefix}/settings/documents.api.json`, "[]"],
  ]);
  const branches = new InMemoryDocsBranchStore();
  branches.addSite(actor.userId, {
    id: siteIdSchema.parse(siteId),
    projectId,
    projectName: "Example",
    projectSlug: "example",
    mainVersionId: versionIdSchema.parse(versionId),
    mainVersionNumber: 1,
    mainArtifactPrefix: prefix,
    mainCreatedAt: new Date("2026-09-24T00:00:00.000Z"),
  });
  const service = new DocsContentService({
    store: createInMemoryDocsContentStore(objects),
    branches,
    entitlements: freePlanEntitlements,
    assets: { head: async () => null },
  });
  const settings = async () =>
    (await service.getOverview(actor, projectId)).siteConfig;
  return {
    save: (...edits: DocsContentEdit[]) =>
      service.applyEdits(actor, projectId, edits),
    settings,
    redirects: async () => (await settings()).working?.redirects,
  };
}

const rename = (href: string, slug: string): DocsContentEdit => ({
  type: "rename_page",
  href,
  title: "Renamed",
  slug,
});

const createPage = (slug: string): DocsContentEdit => ({
  type: "create_page",
  sectionSlug: "default",
  groupIndex: null,
  title: "New",
  slug,
});

describe("redirects of moved pages", () => {
  test("a renamed published page gets a redirect and keeps the other settings", async () => {
    const { save, settings } = fixture();
    const { published } = await settings();
    await save(rename("/guide", "setup"));
    expect((await settings()).working).toEqual({
      ...published,
      redirects: [{ from: "/guide", to: "/setup" }],
    });
  });

  test("a move to another section gets a redirect", async () => {
    const { save, redirects } = fixture();
    await save({
      type: "move_page",
      href: "/faq",
      toSectionSlug: "api",
      toGroupIndex: null,
      beforeHref: null,
    });
    expect(await redirects()).toEqual([{ from: "/faq", to: "/api/faq" }]);
  });

  test("a second rename changes the target, in one save or in two", async () => {
    const twoSaves = fixture();
    await twoSaves.save(rename("/guide", "setup"));
    await twoSaves.save(rename("/setup", "install"));
    expect(await twoSaves.redirects()).toEqual([{ from: "/guide", to: "/install" }]);

    const oneSave = fixture();
    await oneSave.save(rename("/guide", "setup"), rename("/setup", "install"));
    expect(await oneSave.redirects()).toEqual([{ from: "/guide", to: "/install" }]);
  });

  test("the redirect goes away when the old path is a page again", async () => {
    const back = fixture();
    await back.save(rename("/guide", "setup"));
    await back.save(rename("/setup", "guide"));
    expect(await back.redirects()).toBeUndefined();

    const replaced = fixture();
    await replaced.save(rename("/guide", "setup"));
    await replaced.save(createPage("guide"));
    expect(await replaced.redirects()).toBeUndefined();
  });

  test("a page that was never published gets no redirect", async () => {
    const { save, settings } = fixture();
    await save(createPage("draft"));
    await save(rename("/draft", "final"));
    expect((await settings()).working).toBeNull();
  });

  test("a new title, a new order and a deletion add nothing", async () => {
    const { save, settings } = fixture();
    await save(rename("/guide", "guide"), { type: "delete_page", href: "/faq" });
    expect((await settings()).working).toBeNull();
  });
});

describe("redirectsAfterPageMoves", () => {
  const move = {
    moves: [{ from: "/a", to: "/b" }],
    pageHrefs: ["/b"],
    publishedHrefs: ["/a"],
  };

  test("updates the redirects of the owner that lead to the page", () => {
    expect(
      redirectsAfterPageMoves({
        ...move,
        config: { redirects: [{ from: "/old", to: "/a" }, { from: "/x/*", to: "/y/*" }] },
      }),
    ).toEqual([
      { from: "/old", to: "/b" },
      { from: "/x/*", to: "/y/*" },
      { from: "/a", to: "/b" },
    ]);
  });

  test("skips the new entry when the list is full", () => {
    const redirects = Array.from({ length: SITE_REDIRECT_LIMITS.entries }, (_, index) => ({
      from: `/old-${index}`,
      to: index === 0 ? "/a" : "/b",
    }));
    const next = redirectsAfterPageMoves({ ...move, config: { redirects } });
    expect(next).toHaveLength(SITE_REDIRECT_LIMITS.entries);
    expect(next?.[0]).toEqual({ from: "/old-0", to: "/b" });
  });

  test("skips an entry that forms a loop with a wildcard of the owner", () => {
    expect(
      redirectsAfterPageMoves({
        moves: [{ from: "/v1/a", to: "/v2/a" }],
        pageHrefs: ["/v2/a"],
        publishedHrefs: ["/v1/a"],
        config: { redirects: [{ from: "/v2/*", to: "/v1/*" }] },
      }),
    ).toBeNull();
  });

  test("adds nothing for the site root", () => {
    expect(
      redirectsAfterPageMoves({
        moves: [{ from: "/", to: "/intro" }],
        pageHrefs: ["/intro"],
        publishedHrefs: ["/"],
        config: {},
      }),
    ).toBeNull();
  });
});
