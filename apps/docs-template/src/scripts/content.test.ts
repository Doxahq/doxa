import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { describe, expect, test } from "vitest";

import { flattenAccordions } from "./content";

async function flatten(source: string): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkMdx)
    .use(flattenAccordions)
    .use(remarkStringify)
    .process(source);
  return String(file).trim();
}

describe("accordions in the search data", () => {
  test("keeps the title and the content, also in a nested accordion", async () => {
    expect(
      await flatten(
        '<Accordion title="Outer">\n\nText.\n\n<Accordion title="Inner">\n\nMore.\n\n</Accordion>\n\n</Accordion>\n'
      )
    ).toBe("Outer\n\nText.\n\nInner\n\nMore.");
  });

  test("keeps the title of a one-line accordion", async () => {
    expect(await flatten('<Accordion title="Why?">Because.</Accordion>\n')).toBe("Why? Because.");
  });
});
