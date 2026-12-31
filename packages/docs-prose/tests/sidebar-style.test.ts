import {
  DEFAULT_LAYOUT,
  GROUP_HEADING_STYLES,
  PAGE_LINK_STYLES,
  sidebarStyle,
  type SidebarStyle,
} from "@doxahq/site-config";
import { describe, expect, test } from "vitest";

import {
  SIDEBAR_DIVIDER_CLASS,
  SIDEBAR_HEADING_BUTTON_CLASS,
  sidebarGroupClass,
  sidebarHeadingClass,
  sidebarHeadingIconClass,
  sidebarListClass,
  sidebarPageClass,
} from "../src";

const DEFAULT_STYLE = sidebarStyle({});

function styleWith(change: Partial<SidebarStyle>): SidebarStyle {
  return { ...DEFAULT_STYLE, ...change };
}

function classes(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

/** The classes that set the size of a box: padding, margin, font size, line height. */
const BOX_SIZE_CLASS = /^(?:p[xytrbl]?|m[xytrbl]?|text-(?:xs|sm|base|lg|\[)|leading)-/;

describe("sidebar group headings", () => {
  test("bold headings use the text color and a bold font at the size of the page links", () => {
    const heading = classes(sidebarHeadingClass(styleWith({ groupHeadings: "bold" })));
    expect(heading).toEqual(expect.arrayContaining(["text-sm", "font-semibold", "text-foreground"]));
    expect(heading).toContain("py-1.5");
    expect(classes(sidebarPageClass(DEFAULT_STYLE))).toContain("text-sm");
  });

  test("small headings are a small muted label, as the sidebar was before", () => {
    const heading = classes(sidebarHeadingClass(styleWith({ groupHeadings: "small" })));
    expect(heading).toEqual(expect.arrayContaining(["text-[0.7rem]", "text-muted-foreground"]));
    expect(heading).not.toContain("uppercase");
  });

  test("caps headings are small capital letters with wide letter spacing", () => {
    const heading = classes(sidebarHeadingClass(styleWith({ groupHeadings: "caps" })));
    expect(heading).toEqual(
      expect.arrayContaining(["text-[0.7rem]", "uppercase", "tracking-[0.08em]", "text-muted-foreground"])
    );
  });

  test.each(GROUP_HEADING_STYLES)("a %s heading has one box, a full-width flex row", (groupHeadings) => {
    expect(classes(sidebarHeadingClass(styleWith({ groupHeadings })))).toEqual(
      expect.arrayContaining(["flex", "w-full", "items-center", "px-2"])
    );
  });

  test("the icon of a bold heading is larger than the icon of a small label", () => {
    expect(sidebarHeadingIconClass(styleWith({ groupHeadings: "bold" }))).toContain("size-4");
    expect(sidebarHeadingIconClass(styleWith({ groupHeadings: "small" }))).toContain("size-3.5");
    expect(sidebarHeadingIconClass(styleWith({ groupHeadings: "caps" }))).toContain("size-3.5");
  });

  test("the button of a collapsible group does not change the size of the heading box", () => {
    const added = classes(SIDEBAR_HEADING_BUTTON_CLASS);
    expect(added.filter((name) => BOX_SIZE_CLASS.test(name))).toEqual([]);
    expect(added).toEqual(expect.arrayContaining(["cursor-pointer", "hover:bg-muted", "focus-visible:ring-2"]));
  });
});

describe("sidebar page links", () => {
  test("subtle links use the muted text color, so the bold headings stand out", () => {
    expect(classes(sidebarPageClass(styleWith({ pageLinks: "subtle" })))).toEqual(
      expect.arrayContaining(["text-sm", "text-muted-foreground"])
    );
  });

  test("bright links use the text color, a little dimmer", () => {
    expect(classes(sidebarPageClass(styleWith({ pageLinks: "bright" })))).toContain("text-foreground/80");
  });

  test("compact links are smaller and closer together", () => {
    const compact = styleWith({ pageLinks: "compact" });
    expect(classes(sidebarPageClass(compact))).toEqual(expect.arrayContaining(["py-1", "text-[0.8125rem]"]));
    expect(classes(sidebarListClass(compact))).toContain("gap-0.5");
    expect(classes(sidebarListClass(compact, { dense: true }))).toContain("gap-px");
  });

  test.each(PAGE_LINK_STYLES)("%s links keep the list gap of their style, and a dense list is tighter", (pageLinks) => {
    const style = styleWith({ pageLinks });
    const normal = sidebarListClass(style);
    const dense = sidebarListClass(style, { dense: true });
    expect(classes(normal)).toEqual(expect.arrayContaining(["flex", "flex-col"]));
    expect(dense).not.toBe(normal);
  });
});

describe("the space above a group", () => {
  test("draws the line between two groups by default", () => {
    expect(DEFAULT_LAYOUT.groupLines).toBe(true);
    const space = classes(sidebarGroupClass(DEFAULT_STYLE, "after-pages"));
    expect(space).toEqual(expect.arrayContaining(classes(SIDEBAR_DIVIDER_CLASS)));
    expect(space).toEqual(expect.arrayContaining(["mt-2.5", "pt-3.5"]));
  });

  test("is a wider gap without a line when the site turns the lines off", () => {
    expect(sidebarGroupClass(styleWith({ groupLines: false }), "after-pages")).toBe("mt-4");
  });

  test.each(["first", "after-spacer"] as const)("is nothing for a group that is %s", (placement) => {
    expect(sidebarGroupClass(DEFAULT_STYLE, placement)).toBe("");
    expect(sidebarGroupClass(styleWith({ groupLines: false }), placement)).toBe("");
  });
});
