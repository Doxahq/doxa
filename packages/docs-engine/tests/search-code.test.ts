import { describe, expect, test } from "vitest";
import { createRuntimeSearchDocument, extractSearchCode, SEARCH_CODE_MAX_CHARS } from "../src/index";

function page(body: string): string {
  return `---\ntitle: Client\n---\n\n${body}`;
}

describe("extractSearchCode", () => {
  test("returns the lines inside code fences, without the fences", () => {
    const content = page("## Retries\n\nThe client retries failed calls.\n\n```ts\nconst client = createClient({ retries: 3 });\n```\n");
    expect(extractSearchCode(content)).toBe("const client = createClient({ retries: 3 });");
  });

  test("reads tilde fences and skips blank lines", () => {
    expect(extractSearchCode(page("~~~bash\nnpm install acme\n\nacme init\n~~~\n"))).toBe("npm install acme\nacme init");
  });

  test("returns an empty string for a page without code blocks", () => {
    expect(extractSearchCode(page("Plain text only, no samples.\n"))).toBe("");
  });

  test("ignores code-like text in frontmatter", () => {
    expect(extractSearchCode("---\ntitle: \"```\"\n---\n\nText.\n")).toBe("");
  });

  // SECURITY: the index worker runs this on the API for every page of a chat site.
  // About 20 ms on a laptop and 200 ms on a busy CI runner. A quadratic scan
  // of this input takes minutes, so 1 second still catches it.
  test("stays fast on a long whitespace preamble without a closing line", () => {
    const started = performance.now();
    extractSearchCode(`---${" \n".repeat(200_000)}x`);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test("keeps at most the code limit of characters", () => {
    const line = "x".repeat(1_000);
    const content = page("```\n" + Array.from({ length: 30 }, () => line).join("\n") + "\n```\n");
    expect(extractSearchCode(content)).toHaveLength(SEARCH_CODE_MAX_CHARS);
  });
});

describe("search document", () => {
  // SEARCH ARTIFACT SHAPE: search/index.json is frozen by the artifact
  // compatibility gate. Code reaches only the remote index (index worker).
  test("keeps code out of search/index.json documents", () => {
    const document = createRuntimeSearchDocument({ title: "Client", route: "/client", content: page("```\ncreateClient()\n```\n") });
    expect(document).not.toHaveProperty("code");
    expect(document.content).not.toContain("createClient");
  });
});

describe("accordion titles in the search text", () => {
  const texts = (body: string) =>
    createRuntimeSearchDocument({ title: "FAQ", route: "/faq", content: page(body) }).lines;

  test("indexes the title and the content under the current heading", () => {
    expect(texts('## Billing\n\n<Accordion title="Can I get a refund?">\n\nWithin 30 days.\n\n</Accordion>\n')).toEqual([
      { text: "Billing", anchor: "billing" },
      { text: "Can I get a refund?", anchor: "billing" },
      { text: "Within 30 days.", anchor: "billing" },
    ]);
  });

  test("reads a one-line accordion, a quoted > and an escaped quote", () => {
    expect(texts('<Accordion title="Is a > b &quot;true&quot;?" defaultOpen>Yes, always.</Accordion>\n')).toEqual([
      { text: 'Is a > b "true"?' },
      { text: "Yes, always." },
    ]);
  });

  test("reads an opening tag on several lines", () => {
    expect(texts('<Accordion\n  title="Which regions exist?"\n  defaultOpen={true}\n>\n  Two regions.\n</Accordion>\n')).toEqual([
      { text: "Which regions exist?" },
      { text: "Two regions." },
    ]);
  });

  test("leaves an accordion in a code fence as code", () => {
    const body = '```mdx\n<Accordion title="Example">\n```\n';
    expect(texts(body)).toEqual([]);
    expect(extractSearchCode(page(body))).toBe('<Accordion title="Example">');
  });
});
