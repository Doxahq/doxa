import { createHash } from "node:crypto";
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
const siteConfigKey = `${set.artifactPrefix}/settings/site.json`;

beforeEach(resetRuntimeSourceCachesForTests);
afterEach(resetRuntimeSourceCachesForTests);

const redirectTo = (href: string) => ({
  ok: true,
  data: { type: "redirect", href, status: 308 },
});

describe("site redirects", () => {
  const env = () =>
    envWithRedirects([
      { from: "/old", to: "/older" },
      { from: "/older", to: "/getting-started" },
      { from: "/getting-started", to: "/hidden-by-the-page" },
      { from: "/v1/*", to: "/*" },
      { from: "/docs/legacy", to: "/getting-started" },
    ]);

  test.each([
    ["/old", "/getting-started"],
    ["/OLD/", "/getting-started"],
    ["/v1/getting-started", "/getting-started"],
    ["/docs/legacy", "/getting-started"],
  ])("sends %s to %s in one step", async (pathname, target) => {
    expect(await run(env(), "getRouteData", { pathname })).toEqual(redirectTo(target));
    expect(await run(env(), "resolvePage", { pathname })).toEqual(redirectTo(target));
  });

  test("a page wins over a redirect from its path", async () => {
    expect(
      await run(env(), "getRouteData", { pathname: "/getting-started" }),
    ).toMatchObject({ ok: true, data: { type: "page", href: "/getting-started" } });
  });

  test("a path without a redirect stays a missing page", async () => {
    expect(
      await run(env(), "getRouteData", { pathname: "/missing" }),
    ).toMatchObject({ ok: true, data: { type: "not_found" } });
    // The renderer drops the `/docs` prefix of this one, then asks for `/old`.
    expect(
      await run(env(), "resolvePage", { pathname: "/docs/old" }),
    ).toMatchObject({ ok: true, data: { type: "not_found" } });
  });

  test("the renderer never receives the list", async () => {
    const route = await run(env(), "getRouteData", { pathname: "/" });
    expect(route).toMatchObject({ ok: true, data: { siteConfig: { version: 1 } } });
    expect(JSON.stringify(route)).not.toContain("/older");
    expect(
      JSON.stringify(await run(env(), "getResolvedSiteConfig")),
    ).not.toContain("/older");
  });

  test("the pre-render plan does not change", async () => {
    expect(await run(env(), "getPrerenderPlan")).toEqual(
      await run(envWithRedirects(undefined), "getPrerenderPlan"),
    );
  });
});

/** The frozen starter set, with redirects added to its stored site config. */
function envWithRedirects(
  redirects: { from: string; to: string }[] | undefined,
): RuntimeSourceEnv {
  resetRuntimeSourceCachesForTests();
  const siteConfig = JSON.stringify({
    ...JSON.parse(set.objects[siteConfigKey]!),
    redirects,
  });
  const manifest = {
    ...set.manifest,
    siteConfig: {
      path: "settings/site.json",
      sha256: createHash("sha256").update(siteConfig).digest("hex"),
    },
  };
  return {
    DOCS_BUCKET: createTreeBucket({
      ...set.objects,
      [siteConfigKey]: siteConfig,
      [set.manifestPath]: JSON.stringify(manifest),
    }).bucket,
    DOCS_CONTENT_TOKEN: "test-runtime-token",
    DOCS_PUBLIC_BASE_URL: "https://frozen.doxa.page",
  };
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
