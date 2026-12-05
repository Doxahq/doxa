import { afterEach, describe, expect, test, vi } from "vitest";

const startContext = vi.hoisted(() => ({
  current: undefined as { basePath?: string } | undefined,
}));

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  getGlobalStartContext: () => {
    if (!startContext.current) throw new Error("No Start context found.");
    return startContext.current;
  },
}));

import { basePathAttributes, readBasePath, withBasePath } from "./base-path";
import { createBasePathRewrite } from "./base-path-rewrite";

afterEach(() => {
  startContext.current = undefined;
});

describe("withBasePath", () => {
  test("adds the base path of the request to a path on this site", () => {
    startContext.current = { basePath: "/docs" };

    expect(withBasePath("/assets/a.png?v=1")).toBe("/docs/assets/a.png?v=1");
    expect(withBasePath("/")).toBe("/docs");
  });

  test.each(["https://cdn.example.com/a.png", "//cdn.example.com/a.png", "#install", "data:image/png;base64,AA", "a.png"])(
    "leaves %s alone",
    (url) => {
      startContext.current = { basePath: "/docs" };
      expect(withBasePath(url)).toBe(url);
    }
  );

  test("changes nothing for a site at the root, or outside a request", () => {
    expect(readBasePath()).toBe("");
    expect(withBasePath("/guide")).toBe("/guide");
    startContext.current = {};
    expect(withBasePath("/")).toBe("/");
  });
});

test("the html tag names the base path only when there is one", () => {
  expect(basePathAttributes("/docs")).toEqual({ "data-base-path": "/docs" });
  expect(basePathAttributes("")).toEqual({});
});

describe("createBasePathRewrite", () => {
  const rewrite = createBasePathRewrite("/docs");
  const pathOf = (direction: "input" | "output", path: string) => {
    const url = new URL(path, "https://example.com");
    const result = rewrite?.[direction]?.({ url });
    return result instanceof URL ? `${result.pathname}${result.search}` : null;
  };

  test("the router sees the inner path, and links have the public one", () => {
    expect(pathOf("input", "/docs/guide?tab=npm")).toBe("/guide?tab=npm");
    expect(pathOf("input", "/docs")).toBe("/");
    expect(pathOf("output", "/guide?tab=npm")).toBe("/docs/guide?tab=npm");
    expect(pathOf("output", "/")).toBe("/docs");
  });

  test("a site at the root has no rewrite", () => {
    expect(createBasePathRewrite("")).toBeUndefined();
  });
});
