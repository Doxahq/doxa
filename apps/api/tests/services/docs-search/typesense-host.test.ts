import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { createDocsSearchWriters } from "../../../src/services/docs-search/providers";
import { typesenseHostOf } from "../../../src/services/docs-search/typesense-host";

const HOST = "https://cluster.example";
const cluster = { SEARCH_TYPESENSE_HOST: HOST, SEARCH_TYPESENSE_WRITE_KEY: "key" };

describe("typesenseHostOf", () => {
  it.each([undefined, "", " ", "true", " true "])("is on for %j", (enabled) => {
    expect(typesenseHostOf({ ...cluster, SEARCH_TYPESENSE_ENABLED: enabled })).toBe(HOST);
  });

  it.each(["false", "TRUE", "ture", "0", "off"])("is off for %j", (enabled) => {
    expect(typesenseHostOf({ ...cluster, SEARCH_TYPESENSE_ENABLED: enabled })).toBeNull();
  });

  it("has no host without SEARCH_TYPESENSE_HOST", () => {
    expect(typesenseHostOf({ SEARCH_TYPESENSE_ENABLED: "true" })).toBeNull();
  });
});

describe("createDocsSearchWriters", () => {
  it("ignores a set cluster, also a bad host, when Typesense is off", () => {
    const off = { ...cluster, SEARCH_TYPESENSE_HOST: "cluster.example", SEARCH_TYPESENSE_ENABLED: "false" };
    expect(createDocsSearchWriters(off)).toEqual({});
  });

  it("writes to the cluster when the switch is not set", () => {
    expect(createDocsSearchWriters(cluster).typesense).toBeDefined();
  });
});

describe("the API's Wrangler config", () => {
  const config = JSON.parse(readFileSync(new URL("../../../wrangler.json", import.meta.url), "utf8"));

  it("turns Typesense off for local development only", () => {
    expect(config.vars.SEARCH_TYPESENSE_ENABLED).toBe("false");
    expect(config.env.production.vars).not.toHaveProperty("SEARCH_TYPESENSE_ENABLED");
  });
});
