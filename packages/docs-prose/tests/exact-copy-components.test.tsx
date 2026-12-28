import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import { parseRuntimeMdx } from "@doxahq/mdx-runtime";

import { createProseComponents, ProseLink, RuntimeMdxContent } from "../src";

const KnownIcon = ({ className }: { className?: string }) => <svg data-icon="flag" className={className} />;
const components = createProseComponents({
  link: ProseLink,
  resolveIcon: (name) => (name === "flag" ? KnownIcon : null),
});

function render(source: string): string {
  return renderToStaticMarkup(<RuntimeMdxContent document={parseRuntimeMdx(source)} components={components} />);
}

describe("note", () => {
  test("keeps its own title, and draws none for an empty one", () => {
    expect(render("<Note>Text</Note>")).toContain("Note:");
    expect(render('<Note title="" type="warning">Text</Note>')).not.toContain("font-semibold");
  });
});

describe("cards", () => {
  test("take the columns that the page sets, and their own without them", () => {
    expect(render('<CardGrid columns="3"><Card title="A" /></CardGrid>')).toContain("lg:grid-cols-3");
    expect(render('<CardGrid columns="9"><Card title="A" /></CardGrid>')).toContain("2xl:grid-cols-3");
    expect(render('<CardGrid><Card title="A" /></CardGrid>')).toContain("2xl:grid-cols-3");
  });

  test("draw a picture in the place of the icon", () => {
    const html = render('<Card title="A" iconImage="/assets/logo.svg" />');
    expect(html).toContain('src="/assets/logo.svg"');
    expect(render('<Card title="A" icon="flag" />')).toContain('data-icon="flag"');
  });
});

describe("columns", () => {
  test("give each column a place, or take the number of the page", () => {
    expect(render("<Columns>\n<Column>A</Column>\n<Column>B</Column>\n<Column>C</Column>\n</Columns>")).toContain("md:grid-cols-3");
    expect(render('<Columns columns="2">\n<Column>A</Column>\n<Column>B</Column>\n<Column>C</Column>\n</Columns>')).toContain("md:grid-cols-2");
  });
});

describe("small parts of a line", () => {
  test("draw badges, icons and colored text", () => {
    const html = render('A <Badge color="green">New</Badge> <Icon icon="flag" /> <TextStyle color="red" underline>red</TextStyle>');
    expect(html).toContain("bg-green-100");
    expect(html).toContain('data-icon="flag"');
    expect(html).toContain("text-red-700");
    expect(html).toContain("underline-offset-4");
  });

  test("ignore a color or an icon that Doxa does not know", () => {
    const html = render('<Badge color="constructor">New</Badge> <Icon icon="gone" /> <TextStyle color="#f00">x</TextStyle>');
    expect(html).toContain("bg-muted");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("#f00");
  });

  test("put the text of a tooltip in the HTML, and name it for screen readers", () => {
    const html = render('An <Tooltip tip="The key." href="/keys" cta="Keys">API key</Tooltip>.');
    const id = /aria-describedby="([^"]+)"/.exec(html)![1];
    expect(html).toContain(`id="${id}" role="tooltip"`);
    expect(html).toContain("The key.");
    expect(html).toContain('href="/keys"');
  });

  test("a tooltip without text is only its words", () => {
    expect(render("<Tooltip>key</Tooltip>")).not.toContain("tooltip");
  });
});
