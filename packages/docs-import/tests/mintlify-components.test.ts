import { describe, expect, it } from "vitest";

import { bodyOf, mintlifyBody, mintlifyPage } from "./support";

describe("Mintlify components", () => {
  it.each([
    ["Note", '<Note title="" type="note">'],
    ["Info", '<Note title="" type="note">'],
    ["Tip", '<Note title="" type="success">'],
    ["Check", '<Note title="" type="success">'],
    ["Warning", '<Note title="" type="warning">'],
    ["Danger", '<Note title="" type="danger">'],
  ])("turns %s into a note, and adds no title", (name, opening) => {
    expect(mintlifyBody(`<${name}>Some *text*</${name}>`)).toBe(`${opening}\n  Some _text_\n</Note>`);
  });

  it("keeps the title that the source gives a callout", () => {
    expect(mintlifyBody('<Tip title="Good to know">Text</Tip>')).toBe('<Note title="Good to know" type="success">\n  Text\n</Note>');
    expect(mintlifyBody('<Callout color="#FF4444">Text</Callout>')).toBe('<Note title="" type="danger">\n  Text\n</Note>');
  });

  it("turns tabs and code groups into tabs", () => {
    expect(mintlifyBody('<Tabs>\n  <Tab title="One">\n    First\n  </Tab>\n  <Tab title="Two">Second</Tab>\n</Tabs>')).toContain('<TabsContent value="Two">\n    Second');
    const group = mintlifyBody('<CodeGroup>\n\n```js index.js {2}\na\nb\n```\n\n```python\nc\n```\n\n</CodeGroup>');
    expect(group).toContain('<TabsTrigger value="index.js">index.js</TabsTrigger>');
    expect(group).toContain('<TabsTrigger value="Python">Python</TabsTrigger>');
    expect(group).toContain("    ```js {2}\n    a\n    b\n    ```");
  });

  it("turns steps into steps", () => {
    expect(mintlifyBody('<Steps>\n  <Step title="One">\n    Do it\n  </Step>\n  <Step title="Two" icon="x" />\n</Steps>')).toBe(
      '<Step>\n  <StepItem title="One">\n    Do it\n  </StepItem>\n\n  <StepItem title="Two" />\n</Step>',
    );
  });

  it("turns cards into a grid", () => {
    expect(mintlifyBody('<CardGroup cols={2}>\n  <Card title="A" icon="rocket" href="/guide">\n    Text\n  </Card>\n  <Card title="B" href="https://acme.com" horizontal />\n</CardGroup>')).toBe(
      '<CardGrid columns="2">\n  <Card title="A" description="Text" href="/guide" icon="rocket" />\n\n  <Card title="B" href="https://acme.com" external />\n</CardGrid>',
    );
    expect(mintlifyBody('<Tiles><Tile title="T" img="/t.png">Text</Tile></Tiles>', {}, { "t.png": 1 })).toContain('image="/__doxa-import-image/0"');
  });

  it("keeps the marks and the links in the text of a card", () => {
    expect(mintlifyBody('<Card title="A">\n  See **this** [page](/guide).\n</Card>')).toBe('<Card title="A">\n  See **this** [page](/guide).\n</Card>');
    const site = mintlifyPage('<Card title="A" href="/guide" cta="Read more">\n  See [this](/guide).\n</Card>');
    expect(bodyOf(site, "/guide")).toBe('<Card title="A" href="/guide">\n  See this.\n\n  Read more\n</Card>');
    expect(site.report.pagesToCheck.items.map((item) => item.detail)).toEqual(["link in a card"]);
  });

  it("keeps cards without a grid below each other", () => {
    expect(mintlifyBody('<Card title="A" />\n\n<Card title="B" />')).toContain('<CardGrid columns="1">');
    expect(mintlifyBody('<CardGroup cols={3}>\n<Card title="A" />\n</CardGroup>\n\n<Card title="B" />')).toMatch(/<\/CardGrid>\n\n<Card title="B" \/>$/);
  });

  it("keeps columns of any content", () => {
    expect(mintlifyBody('<Columns cols={3}>\n  <Column>\n    One\n  </Column>\n  <Column>\n    ```js\n    a\n    ```\n  </Column>\n</Columns>')).toBe(
      '<Columns columns="3">\n  <Column>\n    One\n  </Column>\n\n  <Column>\n    ```js\n    a\n    ```\n  </Column>\n</Columns>',
    );
    expect(mintlifyBody('<Columns cols={2}>\n  <Card title="A">x</Card>\n  <Card title="B">y</Card>\n</Columns>')).toContain('<CardGrid columns="2">');
  });

  it("turns accordions into accordions", () => {
    expect(mintlifyBody('<AccordionGroup>\n<Accordion title="A" defaultOpen>\nText\n</Accordion>\n<Expandable title="B">More</Expandable>\n</AccordionGroup>')).toBe(
      '<Accordion title="A" defaultOpen>\n  Text\n</Accordion>\n\n<Accordion title="B">\n  More\n</Accordion>',
    );
  });

  it("keeps the copy for the dark mode, and the caption of a frame", () => {
    expect(mintlifyBody('<Frame caption="The *plan*">\n  <img src="/a.png" alt="Plan" className="block dark:hidden" />\n  <img src="/b.png" className="hidden dark:block" />\n</Frame>', {}, { "a.png": 1, "b.png": 1 })).toBe(
      "![Plan](/__doxa-import-image/0#width=auto,align=center,theme=light)\n\n![](/__doxa-import-image/1#width=auto,align=center,theme=dark)\n\n_The plan_",
    );
  });

  it("puts each copy of a picture for one color mode on a line of its own, and keeps a row of badges", () => {
    const images = { "light.png": 1, "dark.png": 1 };
    const card = '<a href="/start">\n  <img src="/light.png" alt="Start" className="block dark:hidden w-full" />\n  <img src="/dark.png" alt="Start" className="hidden dark:block w-full" />\n</a>';
    expect(mintlifyBody(card, {}, images)).toBe(
      "![Start](/__doxa-import-image/0#width=100%25,theme=light)\n\n![Start](/__doxa-import-image/1#width=100%25,theme=dark)",
    );
    expect(mintlifyBody("![Build](/light.png) ![Version](/dark.png)", {}, images)).toBe("![Build](/__doxa-import-image/0#width=auto) ![Version](/__doxa-import-image/1#width=auto)");
  });

  it("keeps the size of an image", () => {
    const images = { "a.png": 1 };
    expect(mintlifyBody('<img src="/a.png" width="240" />', {}, images)).toBe("![](/__doxa-import-image/0#width=240)");
    expect(mintlifyBody('<img src="/a.png" style={{ width: "50%", margin: "0 auto" }} />', {}, images)).toBe("![](/__doxa-import-image/0#width=50%25,align=center)");
    expect(mintlifyBody('Click <img src="/a.png" style={{ zoom: "20%" }} /> now', {}, images)).toBe("Click ![](/__doxa-import-image/0#width=auto,zoom=20,inline) now");
    expect(mintlifyBody("![A](/a.png)", {}, images)).toBe("![A](/__doxa-import-image/0#width=auto)");
  });

  it("keeps the color and the line of a text", () => {
    expect(mintlifyBody('A <u>b</u> <span style={{ color: "#d00", fontWeight: "bold" }}>c</span> <mark>d</mark>')).toBe(
      'A <TextStyle underline>b</TextStyle> **<TextStyle color="red">c</TextStyle>** <TextStyle background="yellow">d</TextStyle>',
    );
  });

  it("lists fields, with the parts of an object", () => {
    const body = mintlifyBody('<ResponseField name="user" type="object" required>\n  The user\n  <Expandable title="properties">\n    <ResponseField name="id" type="string" default="x">Its id</ResponseField>\n  </Expandable>\n</ResponseField>\n<ParamField query="limit" type="number">Max</ParamField>');
    expect(body.match(/<ApiParams>/g)).toHaveLength(2);
    expect(body).toContain('<ApiParam name="user" type="object" required>');
    expect(body).toContain('<Accordion title="properties">\n      <ApiParams>\n        <ApiParam name="id" type="string" default="x">\n          Its id\n\n          Default: `x`');
    expect(body).toContain('<ApiParam name="limit" type="number">');
  });

  it("keeps the labels of a field, and gives no type that the source does not name", () => {
    expect(mintlifyBody('<ParamField body="id" pre={["beta"]} deprecated placeholder="42">Text</ParamField>')).toBe(
      '<ApiParams>\n  <ApiParam name="id" example="42">\n    <Badge>beta</Badge> <Badge>deprecated</Badge>\n\n    Text\n  </ApiParam>\n</ApiParams>',
    );
  });

  it("keeps small components", () => {
    expect(mintlifyBody('A <Tooltip tip="Application key.">key</Tooltip> <Icon icon="flag" /><Badge color="green">new</Badge>.')).toBe(
      'A <Tooltip tip="Application key.">key</Tooltip> <Icon icon="flag" /><Badge color="green">new</Badge>.',
    );
    expect(mintlifyBody('<Update label="May" tags={["Web", "API"]}>\n  Fixes\n</Update>')).toBe("## May\n\n<Badge>Web</Badge> <Badge>API</Badge>\n\nFixes");
    expect(mintlifyBody('<Update label="May 2026" description="v1.2">\n  Fixes\n</Update>')).toBe("## May 2026\n\n_v1.2_\n\nFixes");
  });

  it("keeps a picture that stands for the icon of a card", () => {
    expect(mintlifyBody('<Card title="A" icon="/logo.svg" href="/guide" />', {}, { "logo.svg": 1 })).toBe('<Card title="A" href="/guide" iconImage="/__doxa-import-image/0" />');
  });

  it("reports an icon that Doxa does not have, once", () => {
    const site = mintlifyPage('<Card title="A" icon="slack" />\n\n<Card title="B" icon="slack" />\n\n<Icon icon="slack" />');
    expect(site.report.skipped.items.map((item) => item.detail)).toEqual(['icon "slack"']);
  });

  it("draws trees, diagrams and videos", () => {
    expect(mintlifyBody('<Tree>\n  <Tree.Folder name="src" defaultOpen>\n    <Tree.File name="a.ts" />\n  </Tree.Folder>\n</Tree>')).toBe(
      '<FileTree>\n  <Folder name="src" defaultOpen>\n    <File name="a.ts" />\n  </Folder>\n</FileTree>',
    );
    expect(mintlifyBody("```mermaid\ngraph LR\n  A-->B\n```")).toContain("<Mermaid chart={`graph LR");
    expect(mintlifyBody('<iframe className="w" src="https://www.youtube.com/embed/abcdefghijk" title="Intro"></iframe>')).toBe('<Embed url="https://www.youtube.com/embed/abcdefghijk" title="Intro" />');
  });

  it("takes wrappers, comments and line breaks away", () => {
    expect(mintlifyBody('<div className="p-4">\n  {/* a note */}\n  Text<br/>more\n</div>\n\n<!-- old -->\n\n{" "}')).not.toMatch(/div|note|old|<br/);
  });

  it("keeps the text of components of the site, and reports them", () => {
    const site = mintlifyPage('import { Hero } from "/snippets/hero.jsx";\n\n<Hero size={3}>\n  Kept **text**\n</Hero>\n\n<Gone items={[1]} />');
    expect(bodyOf(site, "/guide")).toBe("Kept **text**");
    expect(site.report.pagesToCheck.items.map((item) => item.detail)).toEqual(["<Hero>", "<Gone>"]);
  });
});

describe("snippets", () => {
  it("puts an imported snippet in its place, with its props", () => {
    const body = mintlifyBody('import Hello from "/snippets/hello.mdx";\nimport { version } from "/snippets/vars.mdx";\n\nexport const city = "Paris";\n\n<Hello name="Ada" />\n\nVersion {version} in {city}.', {
      "snippets/hello.mdx": "---\ntitle: x\n---\n<Note>Hello {name}, see [this](/guide).{missing}</Note>",
      "snippets/vars.mdx": "export const version = '1.2';\nexport const other = () => {\n  return <b>x</b>;\n};\n",
    });
    expect(body).toBe('<Note title="" type="note">\n  Hello Ada, see [this](/guide).\n</Note>\n\nVersion 1.2 in Paris.');
  });

  it("reads the Snippet component", () => {
    expect(mintlifyBody('<Snippet file="a.mdx" />', { "snippets/a.mdx": "From a file" })).toBe("From a file");
  });

  it("finds code groups in snippets", () => {
    const body = mintlifyBody('import A from "/snippets/a.mdx";\nimport B from "/snippets/b.mdx";\n\n<CodeGroup>\n<A />\n<B />\n</CodeGroup>', {
      "snippets/a.mdx": "```js Node\n1\n```", "snippets/b.mdx": "```py\n2\n```",
    });
    expect(body).toContain('<Tabs defaultValue="Node">');
  });

  it("does not follow snippets without end", () => {
    const site = mintlifyPage('import A from "/snippets/a.mdx";\n\n<A />', { "snippets/a.mdx": 'import A from "/snippets/a.mdx";\n\nOnce\n\n<A />' });
    expect(bodyOf(site, "/guide")).toBe("Once");
    expect(site.report.pagesToCheck.items.map((item) => item.detail)).toEqual(["snippets/a.mdx"]);
  });
});

describe("Mintlify text", () => {
  it("keeps names in braces that the writer did not escape", () => {
    const site = mintlifyPage("Open /jobs/{id} with {{ token }} and `{x}`, but not {items.map((a) => a)}.");
    expect(bodyOf(site, "/guide")).toBe("Open /jobs/\\{id} with \\{\\{ token }} and `{x}`, but not .");
    expect(site.report.pagesToCheck.items.map((item) => item.detail)).toEqual(["{…}"]);
  });

  it("reads pages that are not valid MDX", () => {
    const body = mintlifyBody('Unclosed <br> and <p>text\n\n<Note>\n  Inside {\n</Note>\n\n<Card title="A" href="/guide">\n\nLast < 3');
    for (const word of ["Unclosed", "text", "Inside", "Last"]) expect(body).toContain(word);
    expect(body).toContain('<Note title="" type="note">');
  });

  it("knows money from formulas", () => {
    expect(mintlifyBody("From $5 to $10, or $x^2$ and $\\alpha$.")).toBe("From $5 to $10, or `x^2` and `\\alpha`.");
  });
});
