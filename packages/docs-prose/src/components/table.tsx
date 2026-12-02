import type { ComponentProps } from "react";

/**
 * A Markdown table in a box that scrolls sideways. Every column keeps a
 * readable minimum width (see `prose.css`), so a table with many columns or a
 * long unbroken value can be wider than the article. The box keeps that width
 * inside the page.
 */
export function ProseTable(props: ComponentProps<"table">) {
  return (
    <div className="prose-table-scroll">
      <table {...props} />
    </div>
  );
}
