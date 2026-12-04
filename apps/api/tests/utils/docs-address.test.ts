import { describe, expect, test } from "vitest";

import { parseDocsAddress } from "../../src/utils/docs-address";

describe("parseDocsAddress", () => {
  test.each([
    ["docs.example.com", "docs.example.com", null],
    ["https://Docs.Example.com/", "docs.example.com", null],
    ["example.com/docs", "example.com", "/docs"],
    [" https://Example.com/Docs/ ", "example.com", "/Docs"],
    ["www.example.com/help/center", "www.example.com", "/help/center"],
  ])("reads %j", (input, hostname, basePath) => {
    expect(parseDocsAddress(input)).toEqual({ hostname, basePath });
  });

  /** A dropped path would connect the customer's whole site. */
  test.each(["", "/docs", "example.com/docs?x=1", "example.com/docs#a", "example.com/../admin", "example.com/a//b", "exa mple.com/docs", "ftp://example.com/docs"])(
    "refuses %j instead of dropping a part",
    (input) => {
      expect(parseDocsAddress(input)).toBeNull();
    },
  );
});
