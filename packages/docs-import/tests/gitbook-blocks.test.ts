import { describe, expect, it } from "vitest";

import { bodyOf, gitbookBody, gitbookPage } from "./support";

describe("GitBook blocks", () => {
  it("turns hints into notes", () => {
    expect(gitbookBody('{% hint style="info" %}\nKeep **this**.\n{% endhint %}')).toBe('<Note title="" type="note">\n  Keep **this**.\n</Note>');
    expect(gitbookBody('{% hint style="danger" %}\n### Stop\n\nText\n{% endhint %}')).toBe('<Note title="Stop" type="danger">\n  Text\n</Note>');
    expect(gitbookBody('{% hint style="success" %}\nDone\n{% endhint %}')).toBe('<Note title="" type="success">\n  Done\n</Note>');
    expect(gitbookBody('{% hint style="warning" %}\nCare\n{% endhint %}')).toContain('type="warning"');
  });

  it("turns tabs into tabs, also in a list", () => {
    const tabs = '{% tabs %}\n{% tab title="npm" %}\n```bash\nnpm i\n```\n{% endtab %}\n\n{% tab title="A & <B>" %}\nText\n{% endtab %}\n{% endtabs %}';
    const body = gitbookBody(tabs);
    expect(body).toContain('<Tabs defaultValue="npm">');
    expect(body).toContain('<TabsTrigger value="A &amp; &lt;B>">A &amp; &lt;B></TabsTrigger>');
    expect(body).toContain('<TabsContent value="npm">\n    ```bash\n    npm i\n    ```\n  </TabsContent>');
    expect(gitbookBody(`1. First\n\n${tabs.replace(/^/gm, "   ")}\n2. Second`)).toMatch(/^1\. First\n\n {3}<Tabs[\s\S]*<\/Tabs>\n2\. Second$/);
  });

  it("gives two tabs with one name different values", () => {
    expect(gitbookBody('{% tabs %}\n{% tab title="A" %}\n1\n{% endtab %}\n{% tab title="A" %}\n2\n{% endtab %}\n{% endtabs %}')).toContain('<TabsTrigger value="A (2)">A</TabsTrigger>');
  });

  it("keeps the text of blocks without their end", () => {
    const body = gitbookBody('{% tabs %}\n{% tab title="A" %}\nOne\n{% endtab %}\n\n{% tabs %}\n{% tab title="B" %}\nTwo\n{% endtab %}\n\n## Next chapter\n\nThree');
    for (const word of ["One", "Two", "\n## Next chapter", "\nThree"]) expect(body).toContain(word);
  });

  it("turns a stepper into steps with titles", () => {
    expect(gitbookBody("{% stepper %}\n{% step %}\n### Install\n\nRun it.\n{% endstep %}\n\n{% step %}\n### Use\n{% endstep %}\n{% endstepper %}")).toBe(
      '<Step>\n  <StepItem title="Install">\n    Run it.\n  </StepItem>\n\n  <StepItem title="Use" />\n</Step>',
    );
  });

  it("puts the title of code above it", () => {
    expect(gitbookBody('{% code title="src/app.ts" overflow="wrap" lineNumbers="true" %}\n```typescript\nconst a = {};\n```\n{% endcode %}')).toBe(
      "`src/app.ts`\n\n```typescript\nconst a = {};\n```",
    );
  });

  it("shows the text of an image below it, but not in a line of text or next to a caption", () => {
    const images = { "a.png": 10 };
    const picture = "![The map](/__doxa-import-image/0#width=auto,align=center)";
    expect(gitbookBody("![The map](a.png)", {}, images)).toBe(`${picture}\n\n_The map_`);
    expect(gitbookBody("Open ![The map](a.png) now", {}, images)).not.toContain("_The map_");
    expect(gitbookBody("<figure>\n\n![The map](a.png)\n\n<figcaption></figcaption></figure>", {}, images)).toBe(picture);
    expect(gitbookBody('<figure><img src="a.png" alt="The map"><figcaption><p>All rooms</p></figcaption></figure>', {}, images)).toBe(`${picture}\n\n_All rooms_`);
  });

  it("turns page references into cards", () => {
    const body = gitbookBody('{% content-ref url="other.md" %}\n[other.md](other.md)\n{% endcontent-ref %}\n\n{% page-ref page="other.md" %}', { "SUMMARY.md": "* [Guide](guide.md)\n* [The other page](other.md)", "other.md": "# A heading that GitBook does not show" });
    expect(body).toBe('<CardGrid columns="1">\n  <Card title="The other page" href="/other" />\n\n  <Card title="The other page" href="/other" />\n</CardGrid>');
  });

  it("embeds videos, and links to other addresses", () => {
    expect(gitbookBody('{% embed url="https://www.youtube.com/watch?v=abcdefghijk" %}\nMy video\n{% endembed %}')).toBe(
      '<Embed url="https://www.youtube.com/watch?v=abcdefghijk" title="My video" />',
    );
    expect(gitbookBody('{% embed url="https://codepen.io/a/pen/b" %}')).toBe('<Card title="codepen.io" href="https://codepen.io/a/pen/b" external />');
  });

  it("puts included files in their place", () => {
    const body = gitbookBody('Before\n\n{% include ".gitbook/includes/shared.md" %}\n\nAfter', {
      ".gitbook/includes/shared.md": '---\ntitle: Shared\n---\n\n{% hint style="info" %}\nShared [link](../../other.md)\n{% endhint %}',
      "other.md": "# Other",
    });
    expect(body).toBe('Before\n\n<Note title="" type="note">\n  Shared [link](/other)\n</Note>\n\nAfter');
  });

  it("does not follow an include that includes itself", () => {
    expect(gitbookBody('{% include ".gitbook/includes/a.md" %}', { ".gitbook/includes/a.md": 'Text\n\n{% include "a.md" %}' })).toBe("Text");
  });

  it("keeps columns", () => {
    expect(gitbookBody("{% columns %}\n{% column %}\nOne\n{% endcolumn %}\n\n{% column %}\nTwo\n{% endcolumn %}\n{% endcolumns %}")).toBe(
      "<Columns>\n  <Column>\n    One\n  </Column>\n\n  <Column>\n    Two\n  </Column>\n</Columns>",
    );
  });

  it("reports files and blocks that it cannot keep", () => {
    const site = gitbookPage('{% file src=".gitbook/assets/a.pdf" %}\nThe paper\n{% endfile %}\n\n{% strange %}\nKept text\n{% endstrange %}');
    expect(bodyOf(site, "/guide")).toBe("The paper\n\nKept text");
    expect(site.report.pagesToCheck.items.map((item) => item.detail)).toEqual(["{% file %}", "{% strange %}"]);
  });

  it("leaves template tags in code alone", () => {
    expect(gitbookBody("```twig\n{% block x %}{{ y }}{% endblock %}\n```\n\nUse `{% hint %}` here.")).toBe("```twig\n{% block x %}{{ y }}{% endblock %}\n```\n\nUse `{% hint %}` here.");
  });

  it("reads the older API block", () => {
    const body = gitbookBody(`{% swagger method="get" path="/users/{id}" baseUrl="https://api.acme.com" summary="Get a user" %}
{% swagger-description %}
Returns *one* user.
{% endswagger-description %}

{% swagger-parameter in="path" name="id" type="String" required="true" %}
The id
{% endswagger-parameter %}

{% swagger-response status="200: OK" description="Fine" %}
\`\`\`json
{"id": 1}
\`\`\`
{% endswagger-response %}
{% endswagger %}`);
    expect(body).toContain("### Get a user\n\nReturns _one_ user.");
    expect(body).toContain('<ApiEndpoint method="GET" path="/users/{id}">');
    expect(body).toContain('<ApiParam name="id" type="string" location="path" required>\n      The id');
    expect(body).toContain('<ApiResponseExample status="200" contentType="application/json">');
  });
});

describe("HTML in Markdown", () => {
  it("turns details into an accordion", () => {
    expect(gitbookBody("<details>\n\n<summary>More <b>info</b></summary>\n\nHidden *text*\n\n</details>")).toBe('<Accordion title="More info">\n  Hidden _text_\n</Accordion>');
  });

  it("turns a figure into an image with a caption", () => {
    expect(gitbookBody('<figure><img src=".gitbook/assets/a b (1).png" alt="A plan"><figcaption><p>The <strong>plan</strong></p></figcaption></figure>', {}, { ".gitbook/assets/a b (1).png": 10 })).toBe(
      "![A plan](/__doxa-import-image/0#width=auto,align=center)\n\n_The **plan**_",
    );
    expect(gitbookBody('<div align="left"><figure><img src=".gitbook/assets/a.png" alt=""><figcaption></figcaption></figure></div>', {}, { ".gitbook/assets/a.png": 10 })).toBe("![](/__doxa-import-image/0#width=auto)");
  });

  it("keeps the size of an image, and an icon in its line", () => {
    const images = { "a.png": 1 };
    expect(gitbookBody('<figure><img src="a.png" alt="" width="375"><figcaption></figcaption></figure>', {}, images)).toBe("![](/__doxa-import-image/0#width=375,align=center)");
    expect(gitbookBody('Press <img src="a.png" alt="Go" data-size="line"> or ![](a.png) now', {}, images)).toBe("Press ![Go](/__doxa-import-image/0#width=20,inline) or ![](/__doxa-import-image/0#width=auto,inline) now");
  });

  it("keeps both files of a picture for two color modes", () => {
    expect(gitbookBody('<picture><source srcset="dark.png" media="(prefers-color-scheme: dark)"><img src="a.png" alt="Map"></picture>', {}, { "a.png": 1, "dark.png": 1 })).toBe(
      "![Map](/__doxa-import-image/0#width=auto,theme=light)\n\n![Map](/__doxa-import-image/1#width=auto,theme=dark)",
    );
  });

  it("turns a card table into cards", () => {
    const body = gitbookBody(
      `<table data-view="cards"><thead><tr><th></th><th></th><th data-hidden data-card-cover data-type="files"></th><th data-hidden data-card-target data-type="content-ref"></th></tr></thead><tbody>
<tr><td><strong>Start</strong></td><td>Begin here.</td><td></td><td><a href="other.md">other.md</a></td></tr>
<tr><td>Shop</td><td></td><td><a href=".gitbook/assets/a.png">a.png</a></td><td><a href="https://acme.com">https://acme.com</a></td></tr></tbody></table>`,
      { "other.md": "# Other" },
      { ".gitbook/assets/a.png": 10 },
    );
    expect(body).toBe(
      '<CardGrid>\n  <Card title="Start" description="Begin here." href="/other" />\n\n  <Card title="Shop" href="https://acme.com" external image="/__doxa-import-image/0" variant="image" />\n</CardGrid>',
    );
  });

  it("turns an HTML table into a Markdown table", () => {
    expect(gitbookBody('<table><thead><tr><th width="100">Name</th><th align="right">Size</th></tr></thead><tbody><tr><td><code>a|b</code></td><td>1<br>2</td></tr><tr><td colspan="2">All</td></tr></tbody></table>')).toBe(
      "| Name | Size |\n| - | -: |\n| `a\\|b` | 1 2 |\n| All | |",
    );
  });

  it("keeps everything in badly closed tables and lists", () => {
    const table = gitbookBody("<table><tr><td>Head</td></tr>\n<td>Loose</td>\n<p>Between</p></table>");
    for (const word of ["Head", "Loose", "Between"]) expect(table).toContain(word);
    const list = gitbookBody('<ol start="3"><li>Three</li>\nLoose text\n<li>Four</li>\n\n## Next\n\nAfter');
    expect(list).toBe("3. Three\n\n   Loose text\n4. Four\n\n## Next\n\nAfter");
  });

  it("keeps inline marks in Markdown", () => {
    expect(gitbookBody('Press <kbd>Ctrl</kbd>, <mark style="color:red;">red</mark>, x<sup>2</sup>, H<sub>2</sub>O and <a href="https://acme.com">a link</a>.')).toBe(
      'Press `Ctrl`, <TextStyle color="red">red</TextStyle>, x², H₂O and [a link](https://acme.com).',
    );
    expect(gitbookBody("One<br>two")).not.toContain("<br");
  });

  it("does not run scripts or styles, and reports them", () => {
    const site = gitbookPage("<script>alert(1)</script>\n\n<style>a{}</style>\n\nText");
    expect(bodyOf(site, "/guide")).toBe("Text");
    expect(site.report.pagesToCheck.items.map((item) => item.detail)).toEqual(["<script>", "<style>"]);
  });
});

describe("GitBook text", () => {
  it("escapes what MDX would read as code", () => {
    expect(gitbookBody("Use {name} and <YOUR_TOKEN>, a < b && {{x}}.")).toBe("Use \\{name} and \\<YOUR\\_TOKEN>, a \\< b && \\{\\{x}}.");
  });

  it("reads the escapes of GitBook", () => {
    expect(gitbookBody("snake\\_case&#x20;\n\n**bold**&#x20;text &#x26; more &amp; end")).toBe("snake\\_case\n\n**bold** text & more & end");
  });

  it("draws emoji shortcodes, and leaves other colons", () => {
    expect(gitbookBody("Go :rocket: at 10:30:15 :notanemoji:")).toBe("Go 🚀 at 10:30:15 :notanemoji:");
  });

  it("shows formulas as source, and reports the page", () => {
    const site = gitbookPage("Inline $$a_1 + b$$ here\n\n$$\n\\frac{a}{b}\n$$\n\nEnd");
    expect(bodyOf(site, "/guide")).toBe("Inline `a_1 + b` here\n\n```latex\n\\frac{a}{b}\n```\n\nEnd");
    expect(site.report.pagesToCheck.items).toMatchObject([{ detail: "$$" }]);
  });

  it("moves later headings of level 1 down, and drops custom heading ids", () => {
    expect(gitbookBody('# Title\n\n# Second\n\n## Third <a href="#x" id="x"></a>\n\n### Fourth {#my-id}')).toBe("## Second\n\n## Third\n\n### Fourth");
  });

  it("turns GitHub alerts into notes", () => {
    expect(gitbookBody("> [!WARNING]\n> Careful")).toBe('<Note title="Warning" type="warning">\n  Careful\n</Note>');
  });

  it("draws mermaid", () => {
    expect(gitbookBody("```mermaid\ngraph TD\n  A-->B{x}\n```")).toBe("<Mermaid chart={`graph TD\n  A-->B{x}`} />");
  });

  it("keeps a paragraph that starts with the word import", () => {
    expect(gitbookBody("import your data first.\n\nexport it later.")).toBe("&#105;mport your data first.\n\n&#101;xport it later.");
  });
});
