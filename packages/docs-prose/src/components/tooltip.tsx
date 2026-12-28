import { useId, useRef, type ReactNode } from "react";

import type { ProseLinkComponent } from "./link";

const EDGE_SPACE = 8;

export interface TooltipProps {
  /** The text of the box. */
  tip?: string;
  /** A bold line above the text. */
  title?: string;
  /** A link below the text. */
  href?: string;
  /** The words of that link. */
  cta?: string;
  children?: ReactNode;
}

/**
 * Words with an explanation that opens on hover, on keyboard focus and on tap.
 *
 * The box opens with CSS, so it also works before the page is interactive, and
 * its text is in the HTML. The script only keeps it inside the window.
 */
export function createTooltip(Link: ProseLinkComponent) {
  return function Tooltip({ tip, title, href, cta, children }: TooltipProps) {
    const id = useId();
    const box = useRef<HTMLSpanElement>(null);
    if (!tip && !title) return <>{children}</>;

    function keepInWindow() {
      const element = box.current;
      if (!element) return;
      element.style.translate = "";
      const { left, right } = element.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const shift = left < EDGE_SPACE ? EDGE_SPACE - left : Math.min(0, width - EDGE_SPACE - right);
      if (shift !== 0) element.style.translate = `calc(-50% + ${Math.round(shift)}px)`;
    }

    return (
      <span className="group/tooltip relative inline" onMouseEnter={keepInWindow} onFocus={keepInWindow}>
        <span
          tabIndex={0}
          aria-describedby={id}
          className="cursor-help rounded-sm underline decoration-muted-foreground decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {children}
        </span>
        <span
          ref={box}
          id={id}
          role="tooltip"
          // The padding joins the box to the words, so the pointer can reach the link in it.
          className="not-prose absolute bottom-full left-1/2 z-30 hidden w-max max-w-[min(18rem,calc(100vw-1rem))] -translate-x-1/2 pb-1.5 group-focus-within/tooltip:block group-hover/tooltip:block"
        >
          <span className="block rounded-md border bg-popover px-3 py-2 text-left text-xs leading-relaxed font-normal whitespace-normal text-popover-foreground shadow-md">
            {title && <span className="block font-semibold">{title}</span>}
            {tip}
            {href && (
              <Link href={href} className="mt-1 block font-medium underline underline-offset-2">
                {cta || href}
              </Link>
            )}
          </span>
        </span>
      </span>
    );
  };
}
