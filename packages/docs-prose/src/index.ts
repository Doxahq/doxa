/**
 * Shared prose rendering for Doxa documentation pages.
 *
 * One MDX node walk, one prose component set, one article typography class,
 * used by both the published docs renderer (`apps/docs-template`) and the
 * dashboard content preview (`apps/web`). A page therefore looks the same in
 * the editor as it does once it is published.
 *
 * Host-specific pieces — routing, icons, syntax highlighting, interactive
 * components, API reference blocks — are injected. Nothing in this package
 * imports from an application.
 *
 * The stylesheet ships alongside: `@doxahq/docs-prose/styles.css`.
 */

export { ARTICLE_PROSE_CLASS } from "./article";

export {
  SIDEBAR_DIVIDER_CLASS,
  SIDEBAR_HEADING_BUTTON_CLASS,
  SIDEBAR_PAGE_ACTIVE_CLASS,
  SIDEBAR_PAGE_ACTIVE_HOVER_CLASS,
  SIDEBAR_PAGE_HOVER_CLASS,
  sidebarGroupClass,
  sidebarHeadingClass,
  sidebarHeadingIconClass,
  sidebarListClass,
  sidebarPageClass,
  type SidebarGroupPlacement,
} from "./sidebar-style";

export {
  activeTocIndex,
  tocScrollTargets,
  tocTriggers,
  type TocScrollMetrics,
} from "./toc-spy";

export { loadProseHighlighter, type ProseHighlighter } from "./highlight";

export {
  DOCS_ICON_NAMES,
  isDocsIconName,
  type DocsIconName,
} from "./icon-names";

export {
  coreIconNode,
  CORE_ICON_NODES,
  DOCS_ICON_NAME_PATTERN,
  DocsIconSvg,
  docsIconKey,
  docsIconLabel,
  LUCIDE_ICON_COUNT,
  type DocsIconNode,
  type DocsIconSvgProps,
} from "./icons";

export {
  RuntimeMdxContent,
  type ProseComponentMap,
  type ProseElementMap,
  type RuntimeMdxContentProps,
} from "./render/runtime-mdx-content";

export {
  isComponentOnlyParagraph,
  unwrapComponentParagraph,
} from "./render/normalize";

export { createProseComponents, type CreateProseComponentsOptions } from "./components/registry";

export { ProseLink, type ProseLinkComponent, type ProseLinkProps } from "./components/link";
export {
  Accordion,
  ACCORDION_CLASS,
  AccordionChevron,
  createAccordion,
  type AccordionProps,
} from "./components/accordion";
export { Column, Columns, type ColumnsProps } from "./components/columns";
export {
  createBadge,
  createInlineIcon,
  PROSE_COLORS,
  TextStyle,
  type BadgeProps,
  type IconProps,
  type ProseColor,
  type TextStyleProps,
} from "./components/inline";
export { createTooltip, type TooltipProps } from "./components/tooltip";
export { Embed, type EmbedProps } from "./components/embed";
export { ProseTable } from "./components/table";
export { Note, type NoteProps, type NoteVariant } from "./components/note";
export {
  Step,
  StepFrame,
  StepItem,
  StepList,
  type StepFrameProps,
  type StepItemProps,
  type StepProps,
} from "./components/step";
export {
  createFileTree,
  type FileProps,
  type FileTreeComponents,
  type FileTreeIcons,
  type FileTreeProps,
  type FolderProps,
} from "./components/file-tree";
export {
  Card,
  CardGrid,
  createCard,
  type CardDependencies,
  type CardGridProps,
  type CardProps,
  type CardVariant,
  type IconComponent,
  type IconResolver,
  type ImageUrlResolver,
} from "./components/card";
export { Hero, type HeroProps } from "./components/hero";
export { createPre, type PreIcons, type PreProps } from "./components/pre";
export { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/tabs";
export { createMermaid, type DiagramRenderer, type MermaidProps } from "./components/mermaid";
