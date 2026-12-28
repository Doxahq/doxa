import type { Repository } from "../repository";

const TOOL_FILES: readonly [RegExp, string][] = [
  [/(?:^|\/)docusaurus\.config\.[cm]?[jt]s$/, "Docusaurus"],
  [/(?:^|\/)mkdocs(?:\.[\w.-]+)?\.ya?ml$/, "MkDocs"],
  [/(?:^|\/)\.vitepress\/config\.[cm]?[jt]s$/, "VitePress"],
  [/(?:^|\/)antora(?:-playbook)?\.ya?ml$/, "Antora"],
  [/(?:^|\/)fern\/docs\.ya?ml$/, "Fern"],
  [/(?:^|\/)theme\.config\.[jt]sx?$/, "Nextra"],
  [/(?:^|\/)book\.toml$/, "mdBook"],
  [/(?:^|\/)conf\.py$/, "Sphinx"],
  [/(?:^|\/)_sidebar\.md$/, "Docsify"],
  [/(?:^|\/)_config\.ya?ml$/, "Jekyll"],
];

const TOOL_PACKAGES: readonly [string, string][] = [
  ['"@docusaurus/core"', "Docusaurus"],
  ['"vitepress"', "VitePress"],
  ['"vuepress"', "VuePress"],
  ['"@astrojs/starlight"', "Starlight"],
  ['"nextra"', "Nextra"],
  ['"fumadocs-core"', "Fumadocs"],
  ['"docsify"', "Docsify"],
];

/** The docs tool of a repository that is neither GitBook nor Mintlify, for the error message. */
export function findOtherDocsTool(repository: Repository): string | null {
  const paths = [...repository.files.keys()];
  for (const [pattern, name] of TOOL_FILES) if (paths.some((path) => pattern.test(path))) return name;
  for (const [path, source] of repository.files) {
    if (!/(?:^|\/)package\.json$/.test(path)) continue;
    const found = TOOL_PACKAGES.find(([dependency]) => source.includes(dependency));
    if (found) return found[1];
  }
  return null;
}
