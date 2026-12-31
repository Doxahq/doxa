import { SIDEBAR_HEADING_BUTTON_CLASS } from "@doxahq/docs-prose";
import { GROUP_HEADING_STYLES, type ResolvedLayout } from "@doxahq/site-config";
import { describe, expect, test } from "vitest";

import type { MenuRoute } from "@/src/components/sidebar/menu-items";
import { renderPageMenu } from "@/src/components/sidebar/page-menu-test-support";

const TWO_GROUPS: MenuRoute[] = [
  { heading: "Guides", icon: "bookOpen" },
  { title: "Setup", href: "/setup" },
  { title: "Deploy", href: "/deploy" },
  { heading: "Cloud" },
  { title: "AWS", href: "/aws" },
];

const GROUPS_WITH_SPACER: MenuRoute[] = [
  { heading: "Guides" },
  { title: "Setup", href: "/setup" },
  { spacer: true },
  { heading: "Cloud" },
  { title: "AWS", href: "/aws" },
];

const NESTED: MenuRoute[] = [
  { title: "Welcome", href: "/" },
  { heading: "Guides" },
  { title: "Setup", href: "/setup" },
  { heading: "Cloud", depth: 1 },
  { title: "AWS", href: "/aws", depth: 1 },
];

function render(
  routes: MenuRoute[],
  layout: Partial<ResolvedLayout> = {},
  options: { pathname?: string; variant?: "docs" | "reference" } = {}
): Promise<string> {
  return renderPageMenu({ routes, layout, ...options });
}

function classList(attributes: string): string[] {
  return (/class="([^"]*)"/.exec(attributes)?.[1] ?? "").split(/\s+/).filter(Boolean);
}

/**
 * The heading box of a group (the element around its icon and text) and the
 * element around the heading that holds the space above the group.
 */
function headingMarkup(html: string, heading: string) {
  const textAt = html.indexOf(`>${heading}</span>`);
  if (textAt < 0) throw new Error(`The menu has no heading "${heading}".`);
  const tags = [...html.slice(0, textAt).matchAll(/<(div|button)\b([^>]*)>/g)];
  const [group, box] = tags.slice(-2);
  return {
    tag: box[1],
    box: classList(box[2]),
    group: classList(group[2]),
  };
}

function pageClasses(html: string, href: string): string[] {
  const tag = new RegExp(`<a [^>]*href="${href}"[^>]*>`).exec(html);
  if (!tag) throw new Error(`The menu has no link to ${href}.`);
  return classList(tag[0]);
}

function menuClasses(html: string): string[] {
  const tag = /<div [^>]*class="[^"]*pb-6[^"]*"[^>]*>/.exec(html);
  if (!tag) throw new Error("The menu has no list.");
  return classList(tag[0]);
}

function count(html: string, className: string): number {
  return html.split(/class="/).filter((part) => part.split('"')[0].split(" ").includes(className)).length;
}

/** The classes that set the size of a box: padding, margin, font size, line height. */
const BOX_SIZE_CLASS = /^(?:p[xytrbl]?|m[xytrbl]?|text-(?:xs|sm|base|lg|\[)|leading)-/;

describe("the default sidebar look", () => {
  test("draws bold group headings in the text color, over subtle page links", async () => {
    const html = await render(TWO_GROUPS);
    expect(headingMarkup(html, "Guides").box).toEqual(
      expect.arrayContaining(["text-sm", "font-semibold", "text-foreground"])
    );
    expect(pageClasses(html, "/deploy")).toEqual(
      expect.arrayContaining(["text-sm", "text-muted-foreground"])
    );
  });

  test("draws a line between two groups, and none above the first group", async () => {
    const html = await render(TWO_GROUPS);
    expect(headingMarkup(html, "Guides").group).toEqual([]);
    expect(headingMarkup(html, "Cloud").group).toEqual(
      expect.arrayContaining(["border-t", "mt-2.5", "pt-3.5"])
    );
  });

  test("draws the group icon in the color of the heading text", async () => {
    const html = await render(TWO_GROUPS);
    expect(html).toMatch(/<svg [^>]*class="size-4 shrink-0"/);
    expect(html).not.toContain("text-foreground/60");
  });

  test("marks the open page with the brand color", async () => {
    const html = await render(TWO_GROUPS, {}, { pathname: "/setup" });
    expect(pageClasses(html, "/setup")).toEqual(
      expect.arrayContaining(["bg-primary/10", "text-primary", "font-medium"])
    );
    expect(pageClasses(html, "/deploy")).not.toContain("text-primary");
  });
});

describe("lines between groups", () => {
  test("leaves the line out below a spacer, which draws its own", async () => {
    const html = await render(GROUPS_WITH_SPACER);
    expect(headingMarkup(html, "Cloud").group).toEqual([]);
    expect(count(html, "border-t")).toBe(1);
  });

  test("puts a wider gap between groups when the site turns the lines off", async () => {
    const html = await render(TWO_GROUPS, { groupLines: false });
    expect(headingMarkup(html, "Cloud").group).toEqual(["mt-4"]);
    expect(count(html, "border-t")).toBe(0);
  });

  test("separates a top-level group from the pages above it in a nested menu", async () => {
    const html = await render(NESTED);
    expect(headingMarkup(html, "Guides").group).toContain("border-t");
  });
});

describe("other sidebar looks", () => {
  test("draws the old look: small headings, bright page links, no lines", async () => {
    const html = await render(TWO_GROUPS, {
      groupHeadings: "small",
      pageLinks: "bright",
      groupLines: false,
    });
    const { box } = headingMarkup(html, "Cloud");
    expect(box).toEqual(expect.arrayContaining(["text-[0.7rem]", "text-muted-foreground"]));
    expect(box).not.toContain("uppercase");
    expect(pageClasses(html, "/aws")).toContain("text-foreground/80");
    expect(html).toMatch(/<svg [^>]*class="size-3.5 shrink-0"/);
  });

  test("draws caps headings in capital letters with wide letter spacing", async () => {
    const html = await render(TWO_GROUPS, { groupHeadings: "caps" });
    expect(headingMarkup(html, "Guides").box).toEqual(
      expect.arrayContaining(["uppercase", "tracking-[0.08em]"])
    );
  });

  test("draws compact page links smaller and closer together", async () => {
    const html = await render(TWO_GROUPS, { pageLinks: "compact" });
    expect(pageClasses(html, "/aws")).toEqual(
      expect.arrayContaining(["py-1", "text-[0.8125rem]"])
    );
    expect(menuClasses(html)).toContain("gap-0.5");
    const reference = await render(TWO_GROUPS, { pageLinks: "compact" }, { variant: "reference" });
    expect(menuClasses(reference)).toContain("gap-px");
  });

  test("draws a nested group as a row of the page links around it", async () => {
    const html = await render(NESTED);
    const cloud = headingMarkup(html, "Cloud");
    expect(cloud.tag).toBe("button");
    expect(cloud.box).toEqual(expect.arrayContaining(["text-muted-foreground", "font-medium"]));
    expect(cloud.box).not.toContain("font-semibold");
  });
});

describe("collapsible groups", () => {
  test.each(GROUP_HEADING_STYLES)(
    "keep the box and the space of a %s heading, so the setting does not move the menu",
    async (groupHeadings) => {
      const fixed = headingMarkup(await render(TWO_GROUPS, { groupHeadings }), "Cloud");
      const collapsible = headingMarkup(
        await render(TWO_GROUPS, { groupHeadings, collapsibleGroups: true }),
        "Cloud"
      );
      expect(fixed.tag).toBe("div");
      expect(collapsible.tag).toBe("button");
      expect(collapsible.box).toEqual(expect.arrayContaining(fixed.box));
      const added = collapsible.box.filter((name) => !fixed.box.includes(name));
      expect(added.filter((name) => BOX_SIZE_CLASS.test(name))).toEqual([]);
      expect(added).toEqual(
        expect.arrayContaining(SIDEBAR_HEADING_BUTTON_CLASS.split(" ").filter((name) => name !== "justify-between"))
      );
      expect(collapsible.group).toEqual(expect.arrayContaining(fixed.group));
    }
  );

  test("draw no line above the first group, and the line above the next one", async () => {
    const html = await render(TWO_GROUPS, { collapsibleGroups: true });
    expect(headingMarkup(html, "Guides").group).not.toContain("border-t");
    expect(headingMarkup(html, "Cloud").group).toContain("border-t");
  });
});
