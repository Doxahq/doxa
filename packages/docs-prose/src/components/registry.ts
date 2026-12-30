import type { ProseComponentMap } from "../render/runtime-mdx-content";
import { createAccordion } from "./accordion";
import {
  createCard,
  CardGrid,
  type IconComponent,
  type IconResolver,
  type ImageUrlResolver,
} from "./card";
import { Column, Columns } from "./columns";
import { Embed } from "./embed";
import { Hero } from "./hero";
import { createFileTree, type FileTreeIcons } from "./file-tree";
import { createBadge, createInlineIcon, TextStyle } from "./inline";
import { ProseLink, type ProseLinkComponent } from "./link";
import { Note } from "./note";
import { Step, StepItem } from "./step";
import { createTooltip } from "./tooltip";

export interface CreateProseComponentsOptions {
  /** Link used inside prose. Defaults to a plain anchor. */
  link?: ProseLinkComponent;
  /** Maps a card's `image` URL to the URL on the host's site. Defaults to no change. */
  resolveImageUrl?: ImageUrlResolver;
  /** Resolves the `icon` name of a card, an accordion, a badge or an `<Icon>`. Defaults to no icon. */
  resolveIcon?: IconResolver;
  /** Corner marker drawn on an external card. */
  externalIcon?: IconComponent;
  /** Icons for `<FileTree>`. Without them the file tree is left unregistered. */
  fileTreeIcons?: FileTreeIcons;
  /**
   * Components the host supplies instead of the shared ones: an interactive
   * tab set, a syntax-highlighted code block, an API reference block.
   */
  overrides?: Partial<ProseComponentMap>;
}

/**
 * Builds the prose component map.
 *
 * The shared entries are the ones whose appearance defines a documentation
 * page: notes, cards, columns, steps, accordions, text styles, tooltips, and
 * video embeds. Anything a host renders
 * differently — an interactive component, a highlighter, an API block —
 * arrives through `overrides`, so a host extends the map without editing
 * this package.
 */
export function createProseComponents({
  link = ProseLink,
  resolveImageUrl,
  resolveIcon = () => null,
  externalIcon,
  fileTreeIcons,
  overrides = {},
}: CreateProseComponentsOptions = {}): ProseComponentMap {
  return {
    a: link,
    Accordion: createAccordion(resolveIcon),
    Card: createCard({
      link,
      resolveImageUrl,
      resolveIcon,
      ExternalIcon: externalIcon,
    }),
    CardGrid,
    Badge: createBadge(resolveIcon),
    Column,
    Columns,
    Embed,
    Hero,
    Icon: createInlineIcon(resolveIcon),
    Note,
    Step,
    StepItem,
    TextStyle,
    Tooltip: createTooltip(link),
    ...(fileTreeIcons ? createFileTree(fileTreeIcons) : {}),
    ...overrides,
  };
}
