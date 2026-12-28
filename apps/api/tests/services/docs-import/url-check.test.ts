import { describe, expect, test } from "vitest";
import { checkOldUrls, oldUrlPath } from "../../../src/services/docs-import/url-check";

const now = new Date("2026-12-24T12:00:00.000Z");
const check = (urls: string[], previous: Parameters<typeof checkOldUrls>[0]["previous"] = null) =>
  checkOldUrls({
    urls,
    pages: ["/", "/guides/start"],
    redirects: [
      { from: "/old", to: "/guides/start" },
      { from: "/broken", to: "/gone" },
    ],
    previous,
    now,
  });

describe("checkOldUrls", () => {
  test("opens pages, redirects and paths below /docs", () => {
    const result = check(["https://docs.acme.com/guides/start/?x=1#y", "/docs/guides/start", "/old", "/docs", "/nope", "/broken"]);
    expect(result).toMatchObject({ checkedAt: now.toISOString(), total: 6, missingCount: 2 });
    expect(result.results).toEqual([
      { from: "/nope", result: "missing", to: null },
      { from: "/broken", result: "missing", to: null },
      { from: "/guides/start", result: "page", to: "/guides/start" },
      { from: "/docs/guides/start", result: "page", to: "/guides/start" },
      { from: "/old", result: "redirect", to: "/guides/start" },
      { from: "/docs", result: "page", to: "/" },
    ]);
  });

  test("counts one URL once and ignores text that is no URL", () => {
    expect(check(["/old", "/old/", "https://docs.acme.com/old", "mailto:a@b.c", "/%E0%A4%A"]).total).toBe(1);
  });

  test("keeps an accepted check until more URLs are missing", () => {
    const accepted = { ...check(["/a", "/b"]), acceptedAt: "2026-12-24T11:00:00.000Z" };
    expect(check(["/a", "/b"], accepted).acceptedAt).toBe(accepted.acceptedAt);
    expect(check(["/a", "/b", "/c"], accepted).acceptedAt).toBeUndefined();
  });
});

describe("oldUrlPath", () => {
  test.each([
    ["/", "/"],
    ["guide", "/guide"],
    ["/caf%C3%A9/", "/café"],
    ["ftp://x/y", null],
  ])("%s", (input, expected) => {
    expect(oldUrlPath(input)).toBe(expected);
  });
});
