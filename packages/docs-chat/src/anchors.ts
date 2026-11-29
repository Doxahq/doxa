import { slugifyHeading } from "@doxahq/docs-engine";

import type { DocsChatPageHeading } from "./content";

/**
 * A heading anchor as the chat accepts it: letters and digits of every
 * script, `_` and `-`. The rendered page keeps non-Latin letters in its
 * heading ids (`#instalação`), and the search index drops them (`#instalao`).
 */
export const HEADING_ANCHOR = /^[\p{L}\p{M}\p{N}_-]{1,300}$/u;

/**
 * The headings of one page by each anchor that can name them: the id on the
 * rendered page, and the anchor that search results give (`slugifyHeading`).
 * The keys go through `anchorKey`. The first heading wins when two headings
 * share an anchor, as on the page.
 */
export function headingsByAnchor(headings: readonly DocsChatPageHeading[]): ReadonlyMap<string, DocsChatPageHeading> {
  const byAnchor = new Map<string, DocsChatPageHeading>();
  const add = (anchor: string, heading: DocsChatPageHeading) => {
    const key = anchorKey(anchor);
    if (key && !byAnchor.has(key)) byAnchor.set(key, heading);
  };
  for (const heading of headings) add(heading.id, heading);
  for (const heading of headings) add(slugifyHeading(heading.text), heading);
  return byAnchor;
}

/**
 * An anchor as the model wrote it, in the form that `headingsByAnchor` keys
 * use: percent-encoding undone, NFC, lower case. Null when it is not an anchor.
 */
export function readAnchor(value: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  const key = anchorKey(decoded);
  return HEADING_ANCHOR.test(key) ? key : null;
}

/** One form for an anchor, so `Instalação`, `instalação` and its NFD spelling match. */
function anchorKey(anchor: string): string {
  return anchor.normalize("NFC").toLowerCase();
}
