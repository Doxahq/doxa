import { headingSlug } from "@doxahq/mdx-runtime";

import { splitFences } from "./markdown/scan";
import type { PagePlan } from "./site-plan";
import { markdownToPlainText } from "./text";

/**
 * Finds the new id of a heading from its old one. Doxa makes an id from the
 * heading text, and the old tools allowed other ids and other rules.
 */
export class AnchorIndex {
  private readonly pages = new Map<PagePlan, Map<string, string>>();

  translate(page: PagePlan, anchor: string): string {
    let ids = this.pages.get(page);
    if (!ids) {
      ids = readHeadingIds(page.body);
      this.pages.set(page, ids);
    }
    return ids.get(anchor) ?? ids.get(comparable(anchor)) ?? anchor;
  }
}

function comparable(id: string): string {
  return id.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function readHeadingIds(body: string): Map<string, string> {
  const ids = new Map<string, string>();
  const repeats = new Map<string, number>();
  let isFirstTitle = true;
  for (const span of splitFences(body)) {
    if (span.code) continue;
    for (const match of span.text.matchAll(/^[ \t]*(?:(#{1,6})[ \t]+(.{1,1000})|<h([1-6])([^<>]{0,300})>(.{1,1000}?)<\/h[1-6]>.*)$/gm)) {
      const source = match[2] ?? match[5]!;
      // The page title is not a heading of the body.
      if (match[1] === "#" && isFirstTitle) {
        isFirstTitle = false;
        continue;
      }
      const explicit = /\sid=["']([^"']{1,200})["']/.exec(match[4] ?? source)?.[1] ?? /\{#([\w:.-]{1,200})\}\s*$/.exec(source)?.[1];
      const words = markdownToPlainText(source.replace(/\{#[\w:.-]{1,200}\}\s*$/, "").replace(/\s#+\s*$/, ""));
      const base = headingSlug(words) || "section";
      const count = repeats.get(base) ?? 0;
      repeats.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      if (explicit && !ids.has(explicit)) ids.set(explicit, id);
      for (const old of [id, comparable(id), comparable(words)]) if (old && !ids.has(old)) ids.set(old, id);
    }
  }
  return ids;
}
