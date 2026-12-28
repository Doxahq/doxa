import { isPhrasing, stringProp } from "../markdown/nodes";
import { card, cardIcon } from "./cards";
import { boldLine, type ElementConverter } from "./page-converter";

/** A component of the source site itself. Its text stays, and the report names it. */
export const unknownComponent: ElementConverter = (element, page) => {
  const { name = "", props } = element;
  if (name.startsWith("gb:")) {
    page.check(`{% ${name.slice(3)} %}`, "Doxa has no block like this one. Its text was kept.");
    return page.convertFlow(element.children);
  }
  // `<project-id>` with a closing tag, or a web component.
  if (/^[a-z]/.test(name)) return page.convert(element.children);
  const title = stringProp(props, "title");
  const href = stringProp(props, "href");
  const body = page.convert(element.children);
  if (title && href) {
    page.check(`<${name}>`, "This is a component of your own site. Doxa shows it as a card.");
    const description = stringProp(props, "description");
    return [card({ title, href: page.resolveHref(href), ...cardIcon(props?.icon, page), body: description ? [{ type: "text", value: description }] : body })];
  }
  if (href && body.length > 0 && body.every((node) => isPhrasing(node) || node.type === "paragraph")) return page.convertLink(href, element.children);
  page.check(
    `<${name}>`,
    body.length > 0 || title ? "This is a component of your own site. Doxa kept its text." : "This is a component of your own site. Doxa left it out.",
  );
  return title ? [boldLine(title), ...body] : body;
};
