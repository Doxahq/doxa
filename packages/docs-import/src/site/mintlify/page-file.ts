import { stringify } from "yaml";

/** Frontmatter fields of a Mintlify page that the repository format has, in its usual order. */
const FIELDS = ["title", "sidebarTitle", "description", "openapi", "api", "icon", "iconType", "tag", "deprecated", "hidden", "keywords", "mode", "url", "noindex"] as const;
const MAX_KEYWORDS = 50;

/**
 * The `.mdx` file of a page: frontmatter from the page metadata, then the
 * body. `navTitle` is the title of the page in the menu, when the menu gives
 * one that differs from the page.
 */
export function pageFile(metadata: Record<string, unknown>, body: string, navTitle?: string): string {
  const pairs: [string, unknown][] = [];
  for (const key of FIELDS) {
    const value = metadata[key];
    if (typeof value === "string" ? value.trim() : typeof value === "boolean") pairs.push([key, value]);
    else if (Array.isArray(value)) {
      const strings = value.filter((item): item is string => typeof item === "string").slice(0, MAX_KEYWORDS);
      if (strings.length > 0) pairs.push([key, strings]);
    }
  }
  const title = typeof metadata.title === "string" ? metadata.title : undefined;
  const shown = typeof metadata.sidebarTitle === "string" ? metadata.sidebarTitle : title;
  if (navTitle && navTitle !== shown) {
    const at = pairs.findIndex(([key]) => key === "sidebarTitle");
    if (at >= 0) pairs[at] = ["sidebarTitle", navTitle];
    else pairs.splice(title === undefined ? 0 : 1, 0, ["sidebarTitle", navTitle]);
  }
  const frontmatter = pairs.length > 0 ? `---\n${stringify(Object.fromEntries(pairs), { lineWidth: 0 })}---\n\n` : "";
  return `${frontmatter}${body}\n`;
}
