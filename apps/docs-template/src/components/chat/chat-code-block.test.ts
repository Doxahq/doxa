import type { Element } from "hast";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown, { type Options } from "react-markdown";
import rehypePrism from "rehype-prism-plus";
import { describe, expect, it } from "vitest";

import { ChatCodeBlock, codeFenceOf } from "./chat-code-block";

const REHYPE_PLUGINS: Options["rehypePlugins"] = [[rehypePrism, { ignoreMissing: true }]];

/** The `<pre>` node of a fence, after the same highlighter as the chat. */
function preNodeOf(markdown: string): Element | undefined {
  let pre: Element | undefined;
  renderToStaticMarkup(
    createElement(
      Markdown,
      {
        rehypePlugins: REHYPE_PLUGINS,
        components: {
          pre: ({ node }) => {
            pre = node;
            return null;
          },
        },
      },
      markdown
    )
  );
  return pre;
}

function renderAnswer(markdown: string): string {
  return renderToStaticMarkup(
    createElement(
      Markdown,
      { rehypePlugins: REHYPE_PLUGINS, components: { pre: ChatCodeBlock } },
      markdown
    )
  );
}

describe("codeFenceOf", () => {
  it("reads the language and the code without the highlight markup", () => {
    const fence = codeFenceOf(preNodeOf('```ts\nconst ff = new FlagForgeClient({ key: "a<b" });\nawait ff.init();\n```'));
    expect(fence).toEqual({
      language: "ts",
      text: 'const ff = new FlagForgeClient({ key: "a<b" });\nawait ff.init();',
    });
  });

  it("has no language for a fence without one", () => {
    expect(codeFenceOf(preNodeOf("```\nplain text\n```"))).toEqual({ language: undefined, text: "plain text" });
  });

  it("keeps an unknown language as written", () => {
    expect(codeFenceOf(preNodeOf("```weird\nx y\n```")).language).toBe("weird");
  });
});

describe("ChatCodeBlock", () => {
  it("draws a card with the language and a copy button, as the docs do", () => {
    const html = renderAnswer("```bash\npnpm add @flagforge/sdk\n```");
    expect(html).toContain('data-code-language="true"');
    expect(html).toMatch(/data-code-language="true"[^>]*>bash</);
    expect(html).toContain('aria-label="Copy to clipboard"');
    expect(html).toContain("not-prose");
    expect(html).toMatch(/<pre[^>]*class="[^"]*chat-code-block[^"]*bg-background/);
    expect(html).toContain('<span class="code-line">');
  });

  // The inline `code` component must never style a block, also without a language.
  it("keeps the highlighted lines of a fence without a language in the block", () => {
    const html = renderAnswer("```\nplain text\n```");
    expect(html).not.toContain("data-code-language");
    expect(html).toContain('aria-label="Copy to clipboard"');
    expect(html).toMatch(/<code class="block[^"]*code-highlight"><span class="code-line">plain text/);
  });
});
