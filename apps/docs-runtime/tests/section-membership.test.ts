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

/**
 * An imported site: each tab keeps the old addresses of its pages, so a tab
 * lists pages below several paths, and two tabs share `/integrations`.
 */
const sections = [
  { slug: "default", label: "Get Started", default: true },
  { slug: "platform", label: "Platform" },
  { slug: "integrations", label: "Integrations" },
  { slug: "agent-plugins", label: "Agent Plugins" },
];
const navigation: Record<string, Record<string, unknown>[]> = {
  default: [{ title: "Introduction", href: "/introduction" }],
  platform: [
    { title: "Quickstart", href: "/platform/quickstart" },
    { title: "Memory", href: "/core-concepts/memory" },
    { title: "Shared", href: "/vibecoding" },
  ],
  integrations: [{ title: "Overview", href: "/integrations" }, { title: "LangChain", href: "/integrations/langchain" }],
  "agent-plugins": [
    { title: "Claude Code", href: "/integrations/claude-code" },
    { title: "Shared", href: "/vibecoding" },
  ],
};
const unlisted = ["/platform/hidden", "/elsewhere"];

describe("the section of a page", () => {
  test.each([
    ["/introduction", "default"],
    ["/platform/quickstart", "platform"],
    // Listed by a tab whose slug is not its first path segment.
    ["/core-concepts/memory", "platform"],
    ["/integrations/langchain", "integrations"],
    ["/integrations/claude-code", "agent-plugins"],
    // Two tabs list it: the first one wins.
    ["/vibecoding", "platform"],
    // No tab lists it: the path rule.
    ["/platform/hidden", "platform"],
    ["/elsewhere", "default"],
  ])("puts %s in %s", async (href, slug) => {
    const route = await routeData(href);
    expect(route).toMatchObject({ type: "page", currentSection: { slug }, page: { sectionSlug: slug } });
  });

  test("shows the navigation of the tab that lists the page, and its neighbors", async () => {
    const route = await routeData("/core-concepts/memory");
    expect(route).toMatchObject({
      sectionNavigation: navigation.platform,
      previous: { href: "/platform/quickstart" },
      next: { href: "/vibecoding" },
      sectionHomeHrefs: {
        default: "/introduction",
        platform: "/platform/quickstart",
        integrations: "/integrations",
        "agent-plugins": "/integrations/claude-code",
      },
    });
  });

  test("sends the path of a tab without its own page to the first page of the tab", async () => {
    const result = await run(envWith(), "resolvePage", { pathname: "/agent-plugins" });
    expect(result).toMatchObject({ ok: true, data: { type: "redirect", href: "/integrations/claude-code", status: 308 } });
  });

  test("keeps the path rule for a section without a navigation file", async () => {
    const result = await run(envWith({ withoutFiles: ["platform"] }), "getRouteData", { pathname: "/core-concepts/memory" });
    expect(result).toMatchObject({ ok: true, data: { currentSection: { slug: "default" } } });
  });
});

function envWith({ withoutFiles = [] }: { withoutFiles?: string[] } = {}): RuntimeSourceEnv {
  const hrefs = [...new Set([...Object.values(navigation).flat().map((node) => String(node.href)), ...unlisted])];
  const pages = hrefs.map((href) => ({ title: href, href, sourcePath: `source${href}/index.mdx` }));
  const files = Object.fromEntries(
    sections
      .filter(({ slug }) => !withoutFiles.includes(slug))
      .map(({ slug }) => [
        `${set.artifactPrefix}/settings/${slug === "default" ? "documents.json" : `documents.${slug}.json`}`,
        JSON.stringify(navigation[slug]),
      ]),
  );
  return {
    DOCS_BUCKET: createTreeBucket({
      ...set.objects,
      ...Object.fromEntries(
        pages.map((page) => [`${set.artifactPrefix}/${page.sourcePath}`, `---\ntitle: ${page.title}\n---\n\nBody of ${page.href}\n`]),
      ),
      ...files,
      [`${set.artifactPrefix}/settings/sections.json`]: JSON.stringify(sections),
      [set.manifestPath]: JSON.stringify({ ...set.manifest, pages }),
    }).bucket,
    DOCS_CONTENT_TOKEN: "test-runtime-token",
    DOCS_PUBLIC_BASE_URL: "https://frozen.doxa.page",
  };
}

async function routeData(pathname: string): Promise<Record<string, unknown>> {
  const result = await run(envWith(), "getRouteData", { pathname });
  if (!result.ok) throw new Error("The route data did not load.");
  return result.data as Record<string, unknown>;
}

function run(env: RuntimeSourceEnv, operation: RuntimeRequest["operation"], payload?: unknown) {
  return runResolvedRuntimeRequest(env, { resolution: set.resolution, operation, payload });
}
