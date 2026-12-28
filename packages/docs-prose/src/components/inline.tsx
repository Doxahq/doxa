import type { ReactNode } from "react";

import { cn } from "../lib/cn";
import type { IconResolver } from "./card";

/** The colors that a page can name. Each one reads well in the light and the dark mode. */
export const PROSE_COLORS = ["gray", "red", "orange", "yellow", "green", "blue", "purple", "pink"] as const;

export type ProseColor = (typeof PROSE_COLORS)[number];

const BADGE_CLASS: Readonly<Record<ProseColor, string>> = {
  gray: "border-border bg-muted text-muted-foreground",
  red: "border-red-300 bg-red-100 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
  orange: "border-orange-300 bg-orange-100 text-orange-800 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-300",
  yellow: "border-yellow-300 bg-yellow-100 text-yellow-800 dark:border-yellow-900 dark:bg-yellow-950 dark:text-yellow-300",
  green: "border-green-300 bg-green-100 text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-300",
  blue: "border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
  purple: "border-purple-300 bg-purple-100 text-purple-800 dark:border-purple-900 dark:bg-purple-950 dark:text-purple-300",
  pink: "border-pink-300 bg-pink-100 text-pink-800 dark:border-pink-900 dark:bg-pink-950 dark:text-pink-300",
};

const TEXT_CLASS: Readonly<Record<ProseColor, string>> = {
  gray: "text-muted-foreground",
  red: "text-red-700 dark:text-red-400",
  orange: "text-orange-700 dark:text-orange-400",
  yellow: "text-yellow-700 dark:text-yellow-400",
  green: "text-green-700 dark:text-green-400",
  blue: "text-blue-700 dark:text-blue-400",
  purple: "text-purple-700 dark:text-purple-400",
  pink: "text-pink-700 dark:text-pink-400",
};

const BACKGROUND_CLASS: Readonly<Record<ProseColor, string>> = {
  gray: "bg-muted",
  red: "bg-red-100 dark:bg-red-950",
  orange: "bg-orange-100 dark:bg-orange-950",
  yellow: "bg-yellow-100 dark:bg-yellow-950",
  green: "bg-green-100 dark:bg-green-950",
  blue: "bg-blue-100 dark:bg-blue-950",
  purple: "bg-purple-100 dark:bg-purple-950",
  pink: "bg-pink-100 dark:bg-pink-950",
};

function classOf(classes: Readonly<Record<ProseColor, string>>, color: string | undefined): string | undefined {
  return color !== undefined && Object.hasOwn(classes, color) ? classes[color as ProseColor] : undefined;
}

export interface BadgeProps {
  color?: string;
  /** A Lucide icon name. */
  icon?: string;
  children?: ReactNode;
}

/** A short label in a line of text, such as "New" or "Beta". */
export function createBadge(resolveIcon: IconResolver) {
  return function Badge({ color, icon, children }: BadgeProps) {
    const IconComponent = icon ? resolveIcon(icon) : null;
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 align-middle text-xs leading-none font-medium",
          classOf(BADGE_CLASS, color) ?? BADGE_CLASS.gray,
        )}
      >
        {IconComponent && <IconComponent className="size-3 shrink-0" />}
        {children}
      </span>
    );
  };
}

export interface IconProps {
  /** A Lucide icon name. An unknown name draws nothing. */
  icon?: string;
  color?: string;
}

/** An icon in a line of text, as high as the text. */
export function createInlineIcon(resolveIcon: IconResolver) {
  return function Icon({ icon, color }: IconProps) {
    const IconComponent = icon ? resolveIcon(icon) : null;
    return IconComponent ? (
      <IconComponent className={cn("inline-block size-[1.1em] align-[-0.15em]", classOf(TEXT_CLASS, color))} />
    ) : null;
  };
}

export interface TextStyleProps {
  color?: string;
  background?: string;
  underline?: boolean | string;
  children?: ReactNode;
}

/** Text with a color, a background or a line below it: what Markdown has no sign for. */
export function TextStyle({ color, background, underline, children }: TextStyleProps) {
  const backgroundClass = classOf(BACKGROUND_CLASS, background);
  return (
    <span
      className={cn(
        classOf(TEXT_CLASS, color),
        backgroundClass && ["rounded-sm box-decoration-clone px-0.5", backgroundClass],
        (underline === true || underline === "true") && "underline underline-offset-4",
      )}
    >
      {children}
    </span>
  );
}
