import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { doxaIconName } from "../src/icons";
import { LUCIDE_NAMES } from "../src/lucide-names";

it("knows the same icons as the docs renderer", () => {
  const generated = readFileSync(new URL("../../docs-prose/src/icons/generated/lucide-icons.ts", import.meta.url), "utf8");
  const missing = [...LUCIDE_NAMES].filter((name) => !generated.includes(`"${name}"`));
  expect(missing).toEqual([]);
});

it("translates icon names", () => {
  expect(doxaIconName("book-open")).toBe("bookOpen");
  expect(doxaIconName("rocket")).toBe("rocket");
  expect(doxaIconName("magnifying-glass")).toBe("search");
  expect(doxaIconName("fa-solid fa-gear")).toBeDefined();
  expect(doxaIconName("no-such-icon")).toBeUndefined();
  expect(doxaIconName({ code: "x" })).toBeUndefined();
});
