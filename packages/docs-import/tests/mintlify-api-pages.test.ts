import { describe, expect, it } from "vitest";

import { convertDocs } from "../src";
import { finishSiteFiles, type SiteFiles, type SiteTextResult } from "../src/site";
import { isSpecPath, MAX_SPEC_FILES, readSpecFiles } from "../src/site/mintlify/api-specs";
import { readMintlifySite } from "../src/site/mintlify/read-site";
import { compiledParagraph, fakeFetcher, mintlifyHtml, type FakePage, type FakeSite } from "./mintlify-site-support";

const ORIGIN = "https://acme.com";
const DOCS = `${ORIGIN}/docs`;
const SPEC_PATH = "api-reference/openapi.json";

const SPEC = {
  openapi: "3.1.0",
  info: { title: "Acme", version: "1" },
  servers: [{ url: "https://api.acme.com" }],
  paths: {
    "/users": {
      get: {
        summary: "List users",
        responses: { 200: { description: "OK", content: { "application/json": { schema: { $ref: "schemas/user.json#/User" } } } } },
      },
    },
  },
};
const USER_SCHEMA = { User: { type: "object", properties: { id: { type: "string", description: "The id" } } } };

const USERS_PAGE: Partial<FakePage> = {
  pageMetadata: { title: "List users", href: "/api/users", openapi: "GET /users" },
  compiledSource: compiledParagraph("Lists users."),
  openApi: { file: SPEC_PATH },
};

/** The pages `/a` and `/api/users` of acme.com/docs, and the other files that the site serves. */
function site(apiPage: Partial<FakePage> = USERS_PAGE, files: Record<string, string> = {}, options: Partial<FakeSite> = {}): Map<string, string> {
  const fake: FakeSite = { nav: { tabs: [{ tab: "Docs", groups: [{ group: "Start", pages: [{ href: "/a" }, { href: "/api/users" }] }] }] }, deploymentBasePath: "/docs", ...options };
  const page = (href: string, extra: Partial<FakePage>) => mintlifyHtml({ pageMetadata: { title: href, href }, compiledSource: compiledParagraph(`Text of ${href}`), ...extra }, fake);
  return new Map([
    [`${DOCS}/a`, page("/a", {})],
    [`${DOCS}/api/users`, page("/api/users", apiPage)],
    ...Object.entries(files).map(([path, text]): [string, string] => [`${DOCS}/${path}`, text]),
  ]);
}

const SPEC_FILES = { [SPEC_PATH]: JSON.stringify(SPEC), "api-reference/schemas/user.json": JSON.stringify(USER_SCHEMA) };

async function read(pages: Map<string, string>, answers?: Map<string, SiteTextResult>) {
  const fetcher = fakeFetcher(pages, answers);
  return { result: await readMintlifySite(`${DOCS}/a`, fetcher, { maxPages: 100 }), fetcher };
}

function convert(site: SiteFiles) {
  const converted = convertDocs({ repository: "acme.com/docs", path: null, files: finishSiteFiles(site, () => null), images: {}, pageHrefs: site.pageHrefs });
  if (!converted.ok) throw new Error(converted.message);
  return converted.site;
}

function contentAt(converted: ReturnType<typeof convert>, href: string): string {
  const page = converted.pages.find((candidate) => candidate.href === href);
  if (!page) throw new Error(`No page at ${href}`);
  return page.content;
}

describe("API pages of a Mintlify site", () => {
  it("copies an API page with its OpenAPI file and the files that the spec names", async () => {
    const { result, fetcher } = await read(site(USERS_PAGE, SPEC_FILES));
    if (!result.ok) throw new Error(result.message);
    expect(result.site.files["api/users.mdx"]).toBe("---\ntitle: List users\nopenapi: GET /users\n---\n\nLists users.\n");
    expect(result.site.files[SPEC_PATH]).toBe(SPEC_FILES[SPEC_PATH]);
    expect(result.site.files["api-reference/schemas/user.json"]).toBe(SPEC_FILES["api-reference/schemas/user.json"]);
    expect(result.site.skipped).toEqual([]);
    expect(fetcher.calls.slice(-2)).toEqual([[`${DOCS}/${SPEC_PATH}`], [`${DOCS}/api-reference/schemas/user.json`]]);

    const converted = convert(result.site);
    const content = contentAt(converted, "/api/users");
    expect(content).toContain('<ApiEndpoint method="GET" path="/users" baseUrl="https://api.acme.com">');
    expect(content).toContain('<ApiParam name="id" type="string" location="response">');
    expect(content).toContain("Lists users.");
    expect(converted.report.skipped.items).toEqual([]);
  });

  // Mintlify gives both the page and its operation the same text: the description of the page, else the one of the spec.
  it("keeps the description of an API page, and writes the text of the spec once", async () => {
    const once = (content: string, text: string) => expect(content.split(text)).toHaveLength(2);
    const spec = { ...SPEC, paths: { "/users": { get: { ...SPEC.paths["/users"].get, description: "Lists every user." } } } };
    const contentOf = async (description: string) => {
      const page: Partial<FakePage> = { ...USERS_PAGE, pageMetadata: { ...USERS_PAGE.pageMetadata, description }, compiledSource: undefined };
      const { result } = await read(site(page, { ...SPEC_FILES, [SPEC_PATH]: JSON.stringify(spec) }));
      if (!result.ok) throw new Error(result.message);
      return contentAt(convert(result.site), "/api/users");
    };
    const own = await contentOf("Our own words.");
    expect(own).toContain("description: Our own words.\n");
    // A page without text of its own shows the text of the spec.
    once(own, "Lists every user.");
    const fromSpec = await contentOf("Lists every user.");
    expect(fromSpec).toContain("description: Lists every user.\n");
    once(fromSpec, "Lists every user.");
  });

  it("keeps the page and reports why when the OpenAPI file does not download", async () => {
    const { result } = await read(site());
    if (!result.ok) throw new Error(result.message);
    expect(result.site.files["api/users.mdx"]).toContain("openapi: GET /users");
    expect(result.site.skipped).toEqual([
      { sourcePath: SPEC_PATH, href: null, detail: SPEC_PATH, message: "The site answered that this API file does not exist, so its endpoint pages have no fields." },
    ]);
    const converted = convert(result.site);
    expect(contentAt(converted, "/api/users")).toContain('<ApiEndpoint method="GET" path="/users" />');
    expect(converted.report.skipped.items.map(({ detail }) => detail)).toEqual(["1 endpoint page"]);
  });

  it("does not take an HTML answer as the OpenAPI file", async () => {
    const { result } = await read(site(USERS_PAGE, { [SPEC_PATH]: "<!DOCTYPE html><html><body>Page not found</body></html>" }));
    if (!result.ok) throw new Error(result.message);
    expect(result.site.files).not.toHaveProperty(SPEC_PATH);
    expect(result.site.skipped.map(({ message }) => message)).toEqual(["The site sent a file that is not an OpenAPI file, so its endpoint pages have no fields."]);
  });

  it("takes the specs of the config for a page that does not name its file", async () => {
    const page: Partial<FakePage> = { ...USERS_PAGE, openApi: {} };
    const docsConfig = { name: "Acme", api: { openapi: ["/swagger.json"], baseUrl: "https://api.acme.com" } };
    const { result, fetcher } = await read(site(page, { "swagger.json": JSON.stringify(SPEC) }, { docsConfig }));
    if (!result.ok) throw new Error(result.message);
    expect(fetcher.calls.at(-2)).toEqual([`${DOCS}/swagger.json`]);
    expect(JSON.parse(result.site.files["docs.json"]!).api).toEqual(docsConfig.api);
    expect(contentAt(convert(result.site), "/api/users")).toContain('<ApiEndpoint method="GET" path="/users" baseUrl="https://api.acme.com">');
  });

  it("downloads no file for a page with an `api` line", async () => {
    const page: Partial<FakePage> = { pageMetadata: { title: "Create", href: "/api/users", api: "POST https://api.acme.com/users" } };
    const { result, fetcher } = await read(site(page));
    if (!result.ok) throw new Error(result.message);
    expect(result.site.files["api/users.mdx"]).toBe("---\ntitle: Create\napi: POST https://api.acme.com/users\n---\n\nText of /api/users\n");
    expect(fetcher.calls.flat().filter((url) => /\.(?:json|ya?ml)$/.test(url))).toEqual([]);
  });

  it("leaves out an API page of another kind, with a line in the report", async () => {
    const { result } = await read(site({ pageType: "asyncapi", pageMetadata: { title: "Events", href: "/api/users", asyncapi: "/events" } }));
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.site.files).sort()).toEqual(["a.mdx", "docs.json"]);
    expect(result.site.skipped).toEqual([{ sourcePath: "/api/users", href: null, detail: "/api/users", message: expect.stringContaining("this kind of API page") }]);
  });

  it("fails the whole read when the site blocks the OpenAPI file", async () => {
    const url = `${DOCS}/${SPEC_PATH}`;
    const { result } = await read(site(), new Map([[url, { ok: false, url, status: 403, reason: "blocked" } satisfies SiteTextResult]]));
    expect(result.ok ? null : result.code).toBe("docs_site_blocked");
  });
});

describe("readSpecFiles", () => {
  const location = { origin: ORIGIN, basePath: "/docs" };
  const spec = (references: readonly string[]) =>
    JSON.stringify({ openapi: "3.0.0", paths: {}, components: { schemas: Object.fromEntries(references.map((reference, index) => [`S${index}`, { $ref: reference }])) } });

  it("keeps only JSON and YAML paths inside the repository, and no config file", () => {
    expect(["openapi.json", "api/spec.yaml", "v1/spec.v2.YML"].map(isSpecPath)).toEqual([true, true, true]);
    expect(["../openapi.json", "a/../../b.json", "/etc/x.json", "docs.json", "api/mint.json", "spec.html", "a//b.json", ""].map(isSpecPath)).toEqual(
      Array.from({ length: 8 }, () => false),
    );
  });

  it("follows relative `$ref` files and never one on another server or out of the repository", async () => {
    const files = new Map([
      [`${DOCS}/api/openapi.json`, spec(["./parts/a.json#/A", "https://evil.example/x.json", "../../../etc/passwd.json", "//cdn.example/y.json", "#/components/schemas/S0"])],
      [`${DOCS}/api/parts/a.json`, "A:\n  $ref: '../b.yaml#/B'\n"],
      [`${DOCS}/api/b.yaml`, "B:\n  type: string\n"],
    ]);
    const fetcher = fakeFetcher(files);
    const result = await readSpecFiles(["api/openapi.json"], location, fetcher);
    if (!result.ok) throw new Error(result.reason);
    expect(Object.keys(result.files)).toEqual(["api/openapi.json", "api/parts/a.json", "api/b.yaml"]);
    expect(fetcher.calls.flat()).toEqual([...files.keys()]);
    expect(result.skipped).toEqual([]);
  });

  it(`reads at most ${MAX_SPEC_FILES} files and reports the others`, async () => {
    const parts = Array.from({ length: MAX_SPEC_FILES + 5 }, (_, index) => `p${index}.json`);
    const files = new Map([[`${DOCS}/openapi.json`, spec(parts)], ...parts.map((part): [string, string] => [`${DOCS}/${part}`, "{}"])]);
    const fetcher = fakeFetcher(files);
    const result = await readSpecFiles(["openapi.json", "openapi.json"], location, fetcher);
    if (!result.ok) throw new Error(result.reason);
    expect(Object.keys(result.files)).toHaveLength(MAX_SPEC_FILES);
    expect(result.skipped).toEqual([{ sourcePath: "docs.json", href: null, detail: "6 API files", message: expect.stringContaining(`more than ${MAX_SPEC_FILES} files`) }]);
  });

  it("reads a file that two files name once, and reports files past the last `$ref` step", async () => {
    const chain = ["openapi.json", "a.json", "b.json", "c.json", "d.json", "e.json"];
    const files = new Map(chain.slice(0, -1).map((path, index): [string, string] => [`${DOCS}/${path}`, index === 0 ? spec(["a.json", "b.json"]) : `{"$ref": "${chain[index + 1]}"}`]));
    files.set(`${DOCS}/b.json`, '{"x": {"$ref": "c.json"}, "y": {"$ref": "c.json#/Y"}}');
    const fetcher = fakeFetcher(files);
    const result = await readSpecFiles(["openapi.json"], location, fetcher);
    if (!result.ok) throw new Error(result.reason);
    expect(fetcher.calls).toEqual([[`${DOCS}/openapi.json`], [`${DOCS}/a.json`, `${DOCS}/b.json`], [`${DOCS}/c.json`], [`${DOCS}/d.json`]]);
    expect(result.skipped).toEqual([{ sourcePath: "docs.json", href: null, detail: "1 API file", message: expect.stringContaining("steps deep") }]);
  });

  it("reports a part of a spec that does not download", async () => {
    const fetcher = fakeFetcher(new Map([[`${DOCS}/openapi.json`, spec(["gone.json#/X"])]]));
    const result = await readSpecFiles(["openapi.json"], location, fetcher);
    if (!result.ok) throw new Error(result.reason);
    expect(result.skipped).toEqual([
      { sourcePath: "gone.json", href: null, detail: "gone.json", message: "The site answered that this API file does not exist, so some fields of the endpoints in it are missing." },
    ]);
  });
});
