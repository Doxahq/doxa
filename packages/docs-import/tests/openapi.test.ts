import { describe, expect, it } from "vitest";

import { bodyOf, convert, mintlifyConfig, pageAt, sectionNodes, type Files } from "./support";

const SPEC = {
  openapi: "3.1.0",
  info: { title: "Acme", version: "1" },
  servers: [{ url: "https://api.acme.com/v1" }],
  security: [{ bearer: [] }],
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
    schemas: {
      User: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", description: "The id" }, plan: { type: "string", enum: ["free", "pro"] }, friends: { type: "array", items: { $ref: "#/components/schemas/User" } } },
      },
    },
  },
  paths: {
    "/users/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" }, description: "Which **user**" }],
      get: { summary: "Get a user", tags: ["Users"], description: "Reads one user.", responses: { 200: { description: "Found", content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } } }, 404: { description: "Missing" } } },
    },
    "/users": {
      post: {
        summary: "Create a user", tags: ["Users"],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/User" }, example: { id: "u_1" } } } },
        responses: { 201: { description: "Created" } },
      },
    },
    "/internal": { get: { summary: "Internal", tags: ["Users"], "x-hidden": true, responses: {} } },
    "/moved": { get: { summary: "Moved", "x-mint": { href: "/special/moved" }, responses: {} } },
  },
};

/** A spec with a webhook (OpenAPI 3.1), as Mintlify's starter writes it. */
const WEBHOOK_SPEC = {
  ...SPEC,
  paths: {},
  webhooks: {
    "/plant/webhook": {
      post: {
        description: "Information about a new plant added to the store",
        requestBody: {
          description: "Plant added to the store",
          content: { "application/json": { schema: { type: "object", required: ["name"], properties: { name: { type: "string", description: "The name of the plant" } } }, example: { name: "Fern" } } },
        },
        responses: { 200: { description: "Return a 200 status to indicate that the data was received successfully" } },
      },
    },
  },
};

function site(navigation: unknown, files: Files, rest: Record<string, unknown> = {}) {
  return convert({ "docs.json": mintlifyConfig(navigation, rest), ...files });
}

describe("OpenAPI", () => {
  it("writes the endpoint that a page names", () => {
    const result = site({ pages: ["get"] }, { "get.mdx": '---\ntitle: Get\nopenapi: "GET /users/{id}"\n---\n\nMore text', "openapi.json": JSON.stringify(SPEC) });
    const body = bodyOf(result, "/get");
    expect(body).toMatch(/^More text\n\n<ApiEndpoint method="GET" path="\/users\/\{id\}" baseUrl="https:\/\/api\.acme\.com\/v1">/);
    expect(body).toContain("curl --request GET");
    expect(body).toContain('<ApiParams title="Authentication">');
    expect(body).toContain('<ApiParam name="id" type="string" location="path" required>\n      Which **user**');
    expect(body).toContain('<ApiParam name="plan" type="string" location="response" enum="free,pro">');
    expect(pageAt(result, "/get").content).toContain('description: Reads one user.\napiMethod: GET\napiPath: "/users/{id}"');
  });

  it("writes the text that Mintlify shows for a bearer scheme, and names the request example by its client", () => {
    const spec = { ...SPEC, paths: { "/ping": { get: { responses: {} } } } };
    const result = site({ pages: ["ping"] }, { "ping.mdx": '---\ntitle: Ping\nopenapi: "GET /ping"\n---', "openapi.json": JSON.stringify(spec) });
    const body = bodyOf(result, "/ping");
    expect(body).toContain("Bearer authentication header of the form `Bearer <token>`, where `<token>` is your auth token.");
    expect(body).toContain('<ApiRequestExample client="cURL" lang="bash" label="cURL">');
    expect(body).not.toContain("GET request");
  });

  it("writes a webhook page from the webhooks of the spec, with no server, no request and no reference layout", () => {
    const result = site({ pages: ["webhook"] }, { "webhook.mdx": '---\ntitle: New Plant\nopenapi: "WEBHOOK /plant/webhook"\n---', "openapi.json": JSON.stringify(WEBHOOK_SPEC) });
    const page = pageAt(result, "/webhook").content;
    const body = bodyOf(result, "/webhook");
    expect(body).toMatch(/^<ApiEndpoint method="WEBHOOK" path="\/plant\/webhook">/);
    expect(body).toContain('<ApiRequestExample client="Example" lang="json" label="Example">');
    expect(body).toContain('"name": "Fern"');
    expect(body).toContain('<ApiParams title="Authentication">');
    expect(body).toContain('<ApiParam name="name" type="string" location="body" required>');
    expect(body).toContain("Return a 200 status to indicate that the data was received successfully");
    expect(body).not.toContain("curl");
    expect(page).not.toContain("apiMethod");
    expect(result.report.skipped.items).toEqual([]);
  });

  it("makes a page for each webhook of a spec in the menu, after its paths", () => {
    const spec = { ...WEBHOOK_SPEC, paths: { "/ping": { get: { summary: "Ping", responses: {} } } }, webhooks: { newPlant: { post: { summary: "New plant", responses: {} } } } };
    const result = site({ groups: [{ group: "API", openapi: "openapi.json" }] }, { "openapi.json": JSON.stringify(spec) });
    expect(sectionNodes(result)).toEqual([{ heading: "API" }, { title: "Ping", href: "/api-reference/ping" }, { title: "New plant", href: "/api-reference/new-plant" }]);
    expect(bodyOf(result, "/api-reference/new-plant")).toMatch(/^<ApiEndpoint method="WEBHOOK" path="newPlant">/);
  });

  it("reads YAML, and a spec named before the method", () => {
    const yaml = "openapi: 3.0.0\npaths:\n  /ping:\n    get:\n      summary: Ping\n      responses:\n        '200':\n          description: Pong\n";
    const result = site({ pages: ["ping"] }, { "ping.mdx": '---\nopenapi: "admin GET /ping"\n---', "specs/admin.yaml": yaml, "specs/other.json": JSON.stringify(SPEC) });
    expect(pageAt(result, "/ping").content).toMatch(/^---\ntitle: Ping\n[\s\S]*<ApiEndpoint method="GET" path="\/ping">/);
  });

  it("shows the method and the path when there is no spec, and reports it", () => {
    const result = site({ pages: ["a", "b"] }, { "a.mdx": '---\ntitle: A\nopenapi: "DELETE /things/{id}"\n---', "b.mdx": '---\ntitle: B\napi: "POST https://api.acme.com/b"\n---' });
    expect(bodyOf(result, "/a")).toBe('<ApiEndpoint method="DELETE" path="/things/{id}" />');
    expect(bodyOf(result, "/b")).toBe('<ApiEndpoint method="POST" path="/b" baseUrl="https://api.acme.com" />');
    expect(result.report.skipped.items.map((item) => item.sourcePath)).toEqual(["a.mdx"]);
  });

  it("makes the pages of a spec at the addresses of Mintlify", () => {
    const result = site({ groups: [{ group: "API", openapi: "openapi.json" }] }, { "openapi.json": JSON.stringify(SPEC), "intro.mdx": "Hello" });
    expect(result.oldUrls).toEqual(["/api-reference/users/create-a-user", "/api-reference/users/get-a-user", "/intro", "/special/moved"]);
    expect(sectionNodes(result)).toEqual([
      { heading: "API" },
      { heading: "Users", depth: 1 },
      { title: "Get a user", href: "/api-reference/users/get-a-user", depth: 1 },
      { title: "Create a user", href: "/api-reference/users/create-a-user", depth: 1 },
      { title: "Moved", href: "/special/moved" },
    ]);
    expect(pageAt(result, "/api-reference/users/create-a-user").content).toContain('"id": "u_1"');
  });

  it("makes a page for one operation in the menu", () => {
    const result = site({ groups: [{ group: "API", openapi: { source: "openapi.json", directory: "ref" }, pages: ["intro", "POST /users"] }] }, { "openapi.json": JSON.stringify(SPEC), "intro.mdx": "Hello" });
    expect(sectionNodes(result).map((node) => ("href" in node ? node.href : null))).toEqual([null, "/intro", "/ref/users/create-a-user"]);
  });

  it("reports a spec on another server", () => {
    const result = site({ groups: [{ group: "G", pages: ["intro"] }, { group: "API", openapi: "https://api.acme.com/openapi.json" }] }, { "intro.mdx": "Hello" });
    expect(result.report.skipped.items[0]!.detail).toBe("https://api.acme.com/openapi.json");
  });

  it("writes the operations of a GitBook page", () => {
    const result = convert({
      "SUMMARY.md": "* [API](api.md)\n",
      "api.md": '# API\n\n{% openapi src=".gitbook/assets/openapi.json" path="/users" method="post" %}\n[openapi.json](.gitbook/assets/openapi.json)\n{% endopenapi %}\n',
      ".gitbook/assets/openapi.json": JSON.stringify(SPEC),
    });
    expect(bodyOf(result, "/api")).toContain('<ApiEndpoint method="POST" path="/users" baseUrl="https://api.acme.com/v1">');
    expect(bodyOf(result, "/api")).not.toContain("openapi.json");
  });
});
