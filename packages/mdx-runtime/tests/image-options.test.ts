import { describe, expect, test } from "vitest";

import {
  parseRuntimeMdx,
  splitImageOptions,
  withImageOptions,
  type ImageOptions,
  type RuntimeMdxElementNode,
  type RuntimeMdxNode,
} from "../src";

function elements(nodes: readonly RuntimeMdxNode[]): RuntimeMdxElementNode[] {
  return nodes.flatMap((node) =>
    node.type === "element" ? [node, ...elements(node.children ?? [])] : [],
  );
}

function first(source: string, name: string): RuntimeMdxElementNode {
  const found = elements(parseRuntimeMdx(source).nodes).find((node) => node.name === name);
  if (!found) throw new Error(`No <${name}>`);
  return found;
}

describe("image options", () => {
  test.each<ImageOptions>([
    { width: 240 },
    { width: "50%", align: "center" },
    { width: "auto", zoom: 20, inline: true },
    { width: "auto", align: "right", theme: "dark" },
  ])("write and read back %j", (options) => {
    const url = withImageOptions("/assets/a.png", options);
    expect(splitImageOptions(url)).toEqual({ url: "/assets/a.png", options });
  });

  test("leave a fragment that belongs to the address alone", () => {
    for (const url of ["/assets/a.svg#icon", "/a.png#width=wide", "/a.png#width=240,icon", "/a.png#", "/a.png"]) {
      expect(splitImageOptions(url)).toEqual({ url, options: null });
    }
  });

  test("set the style of the image, and never reach its address", () => {
    expect(first("![A](/assets/a.png#width=240,align=center)", "img").props).toMatchObject({
      src: "/assets/a.png",
      style: { width: "240px", maxWidth: "100%", marginLeft: "auto", marginRight: "auto" },
    });
    expect(first("![A](/assets/a.png#width=50%25)", "img").props).toMatchObject({ style: { width: "50%" } });
    expect(first("![A](/assets/a.png#width=auto,theme=dark)", "img").props).toMatchObject({ className: "hidden dark:block" });
  });

  test("do not accept CSS or a size out of range", () => {
    expect(first("![A](/a.png#width=240;color:red)", "img").props).not.toHaveProperty("style");
    expect(first("![A](/a.png#width=99999)", "img").props).not.toHaveProperty("style");
  });
});

describe("GitHub-flavored Markdown", () => {
  test("keeps the line through deleted text", () => {
    expect(first("~~old~~ new", "del").children).toEqual([{ type: "text", value: "old" }]);
  });

  test("keeps the first number of a list", () => {
    expect(first("3. Three\n4. Four", "ol").props).toEqual({ start: 3 });
    expect(first("1. One", "ol").props).toBeUndefined();
  });

  test("shows the boxes of a task list", () => {
    const boxes = elements(parseRuntimeMdx("- [x] Done\n- [ ] Open\n- Plain").nodes).filter((node) => node.name === "input");
    expect(boxes.map((node) => node.props)).toEqual([
      { type: "checkbox", checked: true, disabled: true },
      { type: "checkbox", checked: false, disabled: true },
    ]);
  });

  test("keeps the alignment of a table column", () => {
    const cells = elements(parseRuntimeMdx("| A | B |\n| - | -: |\n| 1 | 2 |").nodes).filter((node) => node.name === "td");
    expect(cells.map((node) => node.props)).toEqual([undefined, { style: { textAlign: "right" } }]);
  });
});

describe("card pictures", () => {
  test("load an uploaded picture and icon from the address of the site", () => {
    const [card] = parseRuntimeMdx('<Card title="A" image="/assets/a.png" iconImage="/assets/i.svg" />', {
      resolveAssetUrl: (url) => `https://cdn.example${url}`,
    }).nodes as RuntimeMdxElementNode[];
    expect(card!.props).toMatchObject({ image: "https://cdn.example/assets/a.png", iconImage: "https://cdn.example/assets/i.svg" });
  });
});
