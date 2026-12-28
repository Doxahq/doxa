import { schema } from "@doxahq/db";
import { DOCS_IMPORT_PREVIEW_OWNER_ID } from "@doxahq/contracts/docs-import";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mock = vi.hoisted(() => ({ createDb: vi.fn(), resolveByHostname: vi.fn(), findCanonicalAddress: vi.fn() }));
vi.mock("@doxahq/db", async (original) => ({
  ...(await original<typeof import("@doxahq/db")>()),
  createDb: mock.createDb,
}));
vi.mock("../../src/repositories/docs-domains", () => ({
  DocsDomainsRepository: vi.fn(() => ({
    resolveByHostname: mock.resolveByHostname,
    findCanonicalAddress: mock.findCanonicalAddress,
  })),
}));
vi.mock("../../src/repositories/preview-channels", async (original) => ({
  ...(await original<typeof import("../../src/repositories/preview-channels")>()),
  PreviewChannelsRepository: vi.fn(() => ({ resolveByHostname: async () => null })),
}));

import { DocsSearchVisibilityRepository } from "../../src/repositories/docs-search-visibility";
import { resolveDocsHost } from "../../src/services/docs-host-resolution";

type Row = Record<string, unknown>;

/** A query whose steps all return itself, and which resolves to `rows`. */
function query(rows: Row[]): unknown {
  const proxy: unknown = new Proxy(Promise.resolve(rows), {
    get: (target, property) =>
      property === "then" ? target.then.bind(target) : () => proxy,
  });
  return proxy;
}

function database(selects: Row[][], updated: Row[] = []) {
  const invalidations: Row[] = [];
  const queries = {
    select: vi.fn(() => query(selects.shift() ?? [])),
    update: () => query(updated),
    insert: (table: unknown) => ({
      values: (values: Row) => {
        // Follow-up purges carry a delayed nextAttemptAt.
        if (table === schema.docsCacheInvalidations && !("nextAttemptAt" in values)) invalidations.push(values);
        return query([values]);
      },
    }),
  };
  mock.createDb.mockReturnValue({
    ...queries,
    transaction: (run: (tx: typeof queries) => Promise<unknown>) => run(queries),
  });
  return { invalidations, select: queries.select };
}

const env = { DOCS_BASE_DOMAIN: "doxa.page" } as never;
const VERSION = "01234567-89ab-4def-8123-456789abcdef";
const liveSite = {
  siteId: "site-1",
  projectId: "project-1",
  projectSlug: "acme",
  publishedVersionId: VERSION,
  artifactPrefix: "sites/site-1/versions/v1",
  manifestPath: "sites/site-1/versions/v1/manifest.json",
  searchProvider: "minisearch",
  searchIndexKey: null,
  hiddenFromSearchEngines: true,
};

beforeEach(() => {
  mock.resolveByHostname.mockResolvedValue(null);
  mock.findCanonicalAddress.mockResolvedValue(null);
});

describe("a site hidden from search engines", () => {
  test("carries the flag on its doxa.page hostname", async () => {
    database([[liveSite]]);
    await expect(resolveDocsHost(env, "acme.doxa.page")).resolves.toMatchObject({
      renderTarget: "production",
      domainKind: "doxa_subdomain",
      hiddenFromSearchEngines: true,
    });
  });

  test("a visible site keeps its resolution shape", async () => {
    database([[{ ...liveSite, hiddenFromSearchEngines: false }]]);
    await expect(resolveDocsHost(env, "acme.doxa.page")).resolves.not.toHaveProperty("hiddenFromSearchEngines");
  });

  test("a change enqueues one invalidation of the site, and no change enqueues none", async () => {
    const changed = database([], [{ siteId: "site-1" }]);
    await new DocsSearchVisibilityRepository(env).setSearchEngineVisibility("project-1", true);
    expect(changed.invalidations).toEqual([expect.objectContaining({ siteId: "site-1" })]);

    const unchanged = database([], []);
    await new DocsSearchVisibilityRepository(env).setSearchEngineVisibility("project-1", true);
    expect(unchanged.invalidations).toEqual([]);
  });
});

describe("the preview of a public import", () => {
  const hostname = "acme--0123456789ab.doxa.page";
  const version = {
    siteId: "site-1",
    projectId: "project-1",
    projectSlug: "acme",
    previewVisibility: "public",
    versionId: VERSION,
    artifactPrefix: "sites/site-1/versions/v1",
    manifestPath: "sites/site-1/versions/v1/manifest.json",
    ownerUserId: DOCS_IMPORT_PREVIEW_OWNER_ID,
  };
  const inOneHour = () => new Date(Date.now() + 3_600_000);

  test("names the repository until it expires", async () => {
    database([[version], [{ repository: "acme/docs", expiresAt: inOneHour() }]]);
    await expect(resolveDocsHost(env, hostname)).resolves.toMatchObject({
      renderTarget: "generation_snapshot",
      importPreview: { repository: "acme/docs" },
    });
  });

  test.each([
    { label: "an expired import", imports: [{ repository: "acme/docs", expiresAt: new Date(0) }] },
    { label: "no open import", imports: [] },
  ])("resolves to nothing with $label", async ({ imports }) => {
    database([[version], imports]);
    await expect(resolveDocsHost(env, hostname)).resolves.toBeNull();
  });

  test("reads no import for the preview of a person's project", async () => {
    const { select } = database([[{ ...version, ownerUserId: "user-1" }]]);
    const resolution = await resolveDocsHost(env, hostname);
    expect(resolution).toMatchObject({ projectId: "project-1" });
    expect(resolution).not.toHaveProperty("importPreview");
    expect(select).toHaveBeenCalledOnce();
  });
});
