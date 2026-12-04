import { describe, expect, test } from "vitest";

import type { BindingRuntimeResolution } from "./binding-runtime-source";
import { readRendererSiteUrl } from "./site-url";

const resolution: BindingRuntimeResolution = {
  siteId: "site-1",
  projectId: "project-1",
  projectSlug: "acme",
  publishedVersionId: "version-1",
  artifactPrefix: "sites/site-1/versions/v1",
  manifestPath: "sites/site-1/versions/v1/manifest.json",
  accessPolicy: "public",
};
const content = { request: async () => ({ ok: true as const, data: null }) };
const scopeWith = (siteUrl?: string) => ({
  content,
  resolution: { ...resolution, ...(siteUrl ? { siteUrl } : {}) },
});
const header = (value: string) =>
  new Headers({ "x-doxa-internal-site-url": value });

describe("readRendererSiteUrl", () => {
  test("reads the resolution of the request, then that of the isolate", () => {
    const env = {
      DOXA_DOCS_CONTENT_RESOLUTION: { ...resolution, siteUrl: "https://acme.doxa.page" },
    };
    expect(readRendererSiteUrl({ env, requestScope: scopeWith("https://example.com/docs") })).toBe(
      "https://example.com/docs"
    );
    expect(readRendererSiteUrl({ env, requestScope: undefined })).toBe("https://acme.doxa.page");
  });

  test("the header is only for a request without a resolution", () => {
    const headers = header("https://example.com/docs");
    expect(readRendererSiteUrl({ env: undefined, requestScope: undefined, headers })).toBe(
      "https://example.com/docs"
    );
    expect(
      readRendererSiteUrl({ env: undefined, requestScope: scopeWith(), headers })
    ).toBeUndefined();
  });

  test.each(["", "example.com/docs", "javascript:alert(1)", "https://example.com/docs?x"])(
    "ignores %j, which is not a site URL",
    (value) => {
      expect(
        readRendererSiteUrl({ env: undefined, requestScope: undefined, headers: header(value) })
      ).toBeUndefined();
    }
  );
});
