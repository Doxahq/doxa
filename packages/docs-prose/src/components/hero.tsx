import type { ReactNode } from "react";

export interface HeroProps {
  title?: string;
  /** Words after the title, in the theme's primary color. */
  accent?: string;
  description?: string;
  children?: ReactNode;
}

/**
 * The centered top of a page, such as the home page of a site with the
 * `landing` layout: a large title, its accent and one line of text.
 */
export function Hero({ title, accent, description, children }: HeroProps) {
  return (
    <div className="not-prose mx-auto max-w-4xl px-4 pt-8 pb-6 text-center lg:pt-10">
      {(title || accent) && (
        <h1 className="mb-4 text-3xl font-bold tracking-tight text-foreground lg:text-4xl">
          {title}
          {title && accent ? " " : null}
          {accent && <span className="text-primary">{accent}</span>}
        </h1>
      )}
      {description && (
        <p className="mx-auto max-w-3xl text-base leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {children && <div className="mt-6">{children}</div>}
    </div>
  );
}
