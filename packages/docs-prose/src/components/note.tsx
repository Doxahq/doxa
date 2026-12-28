import type { ReactNode } from "react";

import { cn } from "../lib/cn";

export type NoteVariant = "note" | "success" | "warning" | "danger";

export interface NoteProps {
  /** The bold first line. An empty title draws no such line, only the text. */
  title?: string;
  type?: NoteVariant;
  children?: ReactNode;
}

const VARIANT_CLASS: Record<NoteVariant, string> = {
  note: "bg-secondary",
  success:
    "dark:bg-green-950 bg-green-100 border-green-300 dark:border-green-900",
  warning:
    "dark:bg-orange-950 bg-orange-100 border-orange-300 dark:border-orange-900",
  danger: "dark:bg-red-950 bg-red-100 border-red-300 dark:border-red-900",
};

export function Note({ children, title = "Note", type = "note" }: NoteProps) {
  return (
    <div
      // The outer margin spaces the note from the blocks around it, and from
      // the next note in a row of notes.
      className={cn(
        "my-5 rounded-md border px-3 py-0.5 text-sm tracking-wide sm:px-3.5",
        !title && "[&>:first-child]:mt-2.5 [&>:last-child]:mb-2.5",
        VARIANT_CLASS[type] ?? VARIANT_CLASS.note,
      )}
    >
      {title ? <p className="-mb-3 text-sm font-semibold">{title}:</p> : null}
      {children}
    </div>
  );
}
