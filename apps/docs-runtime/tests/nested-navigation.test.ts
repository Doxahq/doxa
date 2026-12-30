import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { loadFrozenArtifactSetByName } from "@doxahq/docs-artifact-fixtures";
import {
  resetRuntimeSourceCachesForTests,
  runResolvedRuntimeRequest,
  type RuntimeRequest,
  type RuntimeSourceEnv,
} from "../src/runtime-source";
import { createTreeBucket } from "./support/tree-bucket";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {},
}));

const set = loadFrozenArtifactSetByName(2, "starter");

beforeEach(resetRuntimeSourceCachesForTests);
afterEach(resetRuntimeSourceCachesForTests);

const navigation = [
  { title: "Welcome", href: "/" },
  { heading: "Guides" },
  { title: "Notes", href: "/2024-notes" },
  { title: "Mac", href: "/2024-notes/mac", depth: 1 },
  { heading: "Integrations", depth: 1 },
  { title: "1Password", href: "/integrations/1password", depth: 1 },
  { title: "My page", href: "/API/v1.2/my_page", depth: 2 },
  { title: "Node.js", href: "/guides/node.js" },
];

describe("nested navigation", () => {
  test("keeps the depth of every node and lists the pages in reading order", async () => {
    const route = await routeData(navigation, "/2024-notes/mac");
    expect(route).toMatchObject({
      type: "page",
      sectionNavigation: navigation,
      previous: { href: "/2024-notes" },
      next: { href: "/integrations/1password" },
    });
  });

  test.each([
    ["/", null],
    ["/2024-notes/mac", "Guides"],
    ["/integrations/1password", "Integrations"],
    ["/API/v1.2/my_page", "Integrations"],
    // The group goes on after the nested one.
    ["/guides/node.js", "Guides"],
  ])("resolves %s with its nearest group %s", async (href, sectionHeading) => {
    expect(await routeData(navigation, href)).toMatchObject({
      type: "page",
      href,
      sectionHeading,
      page: { href, body: expect.stringContaining(`Body of ${href}`) },
    });
  });

  test("reads the raw page of a path with a dot", async () => {
    expect(
      await run(envWith(navigation), "getRawPage", { slug: "guides/node.js" }),
    ).toMatchObject({
      ok: true,
      data: { body: expect.stringContaining("Body of /guides/node.js") },
    });
  });

  test("drops a depth that is not a level, and limits one that is too deep", async () => {
    const route = await routeData(
      [
        { heading: "Guides", depth: 0 },
        { title: "Notes", href: "/2024-notes", depth: "1" },
        { spacer: true, depth: 2 },
        { title: "Mac", href: "/2024-notes/mac", depth: 40 },
      ],
      "/2024-notes",
    );
    expect(route.sectionNavigation).toEqual([
      { heading: "Guides" },
      { title: "Notes", href: "/2024-notes" },
      { spacer: true },
      { title: "Mac", href: "/2024-notes/mac", depth: 5 },
    ]);
  });

  test("keeps the icon of a group, and drops one that is not an icon name", async () => {
    const route = await routeData(
      [
        { heading: "Guides", icon: "lightbulb" },
        { title: "Notes", href: "/2024-notes" },
        { heading: "Integrations", icon: "fa-solid fa-plug", depth: 1 },
        { title: "Mac", href: "/2024-notes/mac", depth: 1 },
        { heading: "More", icon: 7 },
        { title: "1Password", href: "/integrations/1password" },
      ],
      "/2024-notes",
    );
    expect(route.sectionNavigation).toEqual([
      { heading: "Guides", icon: "lightbulb" },
      { title: "Notes", href: "/2024-notes" },
      { heading: "Integrations", depth: 1 },
      { title: "Mac", href: "/2024-notes/mac", depth: 1 },
      { heading: "More" },
      { title: "1Password", href: "/integrations/1password" },
    ]);
  });
});

/** The frozen starter set with another navigation, and a page for each entry. */
function envWith(nodes: ReadonlyArray<Record<string, unknown>>): RuntimeSourceEnv {
  const pages = nodes.flatMap(({ title, href }) =>
    typeof title === "string" && typeof href === "string"
      ? [
          {
            title,
            href,
            sourcePath: href === "/" ? "source/index.mdx" : `source${href}/index.mdx`,
          },
        ]
      : [],
  );
  return {
    DOCS_BUCKET: createTreeBucket({
      ...set.objects,
      ...Object.fromEntries(
        pages.map((page) => [
          `${set.artifactPrefix}/${page.sourcePath}`,
          `---\ntitle: ${page.title}\n---\n\nBody of ${page.href}\n`,
        ]),
      ),
      [`${set.artifactPrefix}/settings/documents.json`]: JSON.stringify(nodes),
      [set.manifestPath]: JSON.stringify({ ...set.manifest, pages }),
    }).bucket,
    DOCS_CONTENT_TOKEN: "test-runtime-token",
    DOCS_PUBLIC_BASE_URL: "https://frozen.doxa.page",
  };
}

async function routeData(
  nodes: ReadonlyArray<Record<string, unknown>>,
  pathname: string,
): Promise<Record<string, unknown>> {
  const result = await run(envWith(nodes), "getRouteData", { pathname });
  if (!result.ok) throw new Error("The route data did not load.");
  return result.data as Record<string, unknown>;
}

function run(
  env: RuntimeSourceEnv,
  operation: RuntimeRequest["operation"],
  payload?: unknown,
) {
  return runResolvedRuntimeRequest(env, {
    resolution: set.resolution,
    operation,
    payload,
  });
}
