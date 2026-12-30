import type { ConvertedBranding, ConvertedRedirect, ConvertedSection, ConvertedSiteLinks } from "./types";
import type { DocsImportTool } from "@doxahq/contracts/docs-import";

/** One page before its text is converted. All links are resolved against the list of these. */
export interface PagePlan {
  sourcePath: string;
  href: string;
  /** Every path that the old site answered for the page, with its first slash. */
  oldPaths: string[];
  title: string;
  /** Plain Markdown source without frontmatter. Empty for a generated API page. */
  body: string;
  description?: string;
  icon?: string;
  keywords?: string[];
  /** The Doxa page layout. Absent for the docs layout. */
  layout?: "wide" | "landing";
  /** Address of the wide picture above the text, as the source writes it. */
  cover?: string;
  /** Labels above the text. */
  tags?: PageTag[];
  operation?: OperationReference;
}

/** A label of a page, such as "Enterprise". Color and icon are names of the source tool. */
export interface PageTag {
  label: string;
  color: string | undefined;
  icon: string | undefined;
}

/** `GET /users`, and the spec file when the source names one. */
export interface OperationReference {
  method: string;
  path: string;
  /** Repository path. */
  spec?: string;
  /** `https://api.example.com`, from a Mintlify `api:` line. */
  server?: string;
}

export interface SitePlan {
  tool: DocsImportTool;
  /** The docs folder. Empty for the repository root. */
  docsPath: string;
  pages: PagePlan[];
  sections: ConvertedSection[];
  redirects: ConvertedRedirect[];
  /** The paths of the redirects of the old site. */
  oldPaths: string[];
  homePage?: string;
  branding: ConvertedBranding;
  links?: ConvertedSiteLinks;
}
