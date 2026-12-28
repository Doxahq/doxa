import type { ReactNode } from "react";

import type { IconResolver } from "./card";

export interface AccordionProps {
  title?: string;
  /** A Lucide icon name, drawn before the title. */
  icon?: string;
  defaultOpen?: boolean;
  children?: ReactNode;
}

/**
 * The parts of an accordion. The editor draws them around its own editable
 * title and body, so both look the same.
 */
export const ACCORDION_CLASS = {
  root: "my-5 overflow-hidden rounded-md border",
  title: "px-3 py-2.5 font-medium sm:px-3.5",
  body: "border-t px-3 py-3 sm:px-3.5 [&>:first-child]:mt-0 [&>:last-child]:mb-0",
} as const;

/**
 * Optional details behind a title. It is a native disclosure, so it opens
 * without JavaScript, and the closed content stays in the HTML for search
 * engines and for find in page.
 */
export function createAccordion(resolveIcon: IconResolver) {
  return function Accordion({ title = "Details", icon, defaultOpen = false, children }: AccordionProps) {
    const IconComponent = icon ? resolveIcon(icon) : null;
    return (
      <details
        data-slot="accordion"
        open={defaultOpen}
        // Accordions in a row join into one bordered group.
        className={`${ACCORDION_CLASS.root} has-[+[data-slot=accordion]]:rounded-b-none [[data-slot=accordion]+&]:-mt-5 [[data-slot=accordion]+&]:rounded-t-none [[data-slot=accordion]+&]:border-t-0`}
      >
        <summary
          className={`${ACCORDION_CLASS.title} flex cursor-pointer list-none items-center gap-2.5 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden`}
        >
          <AccordionChevron className="transition-transform [details[open]>summary>&]:rotate-90" />
          {IconComponent && <IconComponent className="size-4 shrink-0 text-muted-foreground" />}
          <span className="min-w-0 break-words">{title}</span>
        </summary>
        <div className={ACCORDION_CLASS.body}>{children}</div>
      </details>
    );
  };
}

/** Accordion without icons, used where the host has none. */
export const Accordion = createAccordion(() => null);

export function AccordionChevron({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`size-4 shrink-0 text-muted-foreground ${className}`}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
