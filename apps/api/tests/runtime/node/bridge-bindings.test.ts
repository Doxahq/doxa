import { describe, expect, it } from "vitest";
import { BRIDGE_KEY_HEADER, serveRemoteCall } from "@doxahq/api-bridge";
import { BridgeClient, createBridgedBindings } from "../../../src/runtime/node/bindings/bridge-bindings";

const KEY = "b".repeat(40);

/** An edge that answers each bridge call with `answer` and records the paths. */
function bridgeTo(answer: (args: unknown[]) => unknown) {
  const paths: string[] = [];
  const client = new BridgeClient({
    baseUrl: "https://api.doxa.so",
    key: KEY,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      paths.push(new URL(request.url).pathname);
      return serveRemoteCall(request, { keyHeader: BRIDGE_KEY_HEADER, key: KEY }, answer);
    },
  });
  return { bindings: createBridgedBindings(client), paths };
}

describe("bridged docs cache binding", () => {
  it("reads the warm status through the edge", async () => {
    const status = { siteId: "site-1", releaseId: null, startedAt: null, finishedAt: null, pools: [] };
    const { bindings, paths } = bridgeTo((args) => (args[0] as { siteId: string }).siteId === "site-1" ? status : null);

    await expect(bindings.DOCS_CACHE_INVALIDATOR.getWarmStatus?.({ siteId: "site-1" })).resolves.toEqual(status);
    expect(paths).toEqual(["/__bridge/call/DOCS_CACHE_INVALIDATOR/getWarmStatus"]);
  });

  it("throws the edge's error, for a dispatcher without the method", async () => {
    const { bindings } = bridgeTo(() => {
      throw new TypeError("DOCS_CACHE_INVALIDATOR.getWarmStatus is not a method.");
    });

    await expect(bindings.DOCS_CACHE_INVALIDATOR.getWarmStatus?.({ siteId: "site-1" })).rejects.toThrow(/not a method/);
  });
});

describe("bridged site reader", () => {
  it("reads pages and files through the edge, with the bytes intact", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10]);
    const { bindings, paths } = bridgeTo((args) => {
      const [urls] = args;
      if (!Array.isArray(urls)) throw new TypeError("expected a list");
      return urls.map((url) => ({ ok: true, url, finalUrl: url, contentType: "image/png", bytes }));
    });

    await expect(bindings.SITE_READER.readBytes(["https://docs.acme.com/a.png"])).resolves.toEqual([
      { ok: true, url: "https://docs.acme.com/a.png", finalUrl: "https://docs.acme.com/a.png", contentType: "image/png", bytes },
    ]);
    await bindings.SITE_READER.readText(["https://docs.acme.com/guide"]);
    expect(paths).toEqual(["/__bridge/call/SITE_READER/readBytes", "/__bridge/call/SITE_READER/readText"]);
  });

  it("throws the edge's error, so a missing binding fails the call", async () => {
    const { bindings } = bridgeTo(() => {
      throw new Error("The edge Worker has no SITE_READER binding.");
    });

    await expect(bindings.SITE_READER.readText(["https://docs.acme.com/"])).rejects.toThrow(/no SITE_READER binding/);
  });
});
