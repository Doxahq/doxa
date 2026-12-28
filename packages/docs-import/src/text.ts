/** `Getting Started & More` → `getting-started-and-more`. The GitBook rule: underscores and digits stay. */
export function gitbookSlug(text: string): string {
  return trimDashes(text.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().replace(/&/g, "-and-").replace(/[^a-z0-9_]+/g, "-"));
}

function trimDashes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === "-") start += 1;
  while (end > start && text[end - 1] === "-") end -= 1;
  return text.slice(start, end);
}

/** A title for a page or folder that names itself only by its file: `api-keys` → `Api keys`. */
export function humanizeSlug(slug: string): string {
  const words = slug.replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Untitled";
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", hellip: "…",
  mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", rarr: "→",
  larr: "←", uarr: "↑", darr: "↓", times: "×", deg: "°", check: "✓", lbrace: "{", rbrace: "}", lcub: "{", rcub: "}",
  euro: "€", pound: "£", laquo: "«", raquo: "»", ge: "≥", le: "≤", ne: "≠", plusmn: "±", zwj: "", zwnj: "",
};

/** Decodes the HTML entities that documentation uses. An unknown one stays as text. */
export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z]{2,8}));/g, (match, decimal?: string, hex?: string, name?: string) => {
    if (name) return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name]! : match;
    const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
  });
}

/** Plain text of a line of Markdown: a title or a heading, without its markup. */
export function markdownToPlainText(markdown: string): string {
  const text = markdown
    .replace(/<!--.*?-->/g, "")
    .replace(/<\/?[A-Za-z][^<>]{0,500}>/g, "")
    .replace(/!\[([^\][]{0,300})\]\([^()]{0,1000}\)/g, "$1")
    .replace(/\[([^\][]{0,500})\]\([^()]{0,1000}\)/g, "$1")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/(^|[^\w*\\])[*_]([^*_]{1,300})[*_](?!\w)/g, "$1$2")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1");
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

/** Removes what editors leave in a file: a byte order mark, zero-width characters and CRLF. */
export function cleanSource(source: string): string {
  return source.replace(/^\uFEFF/, "").replace(/[\u200B\u2060\uFEFF\u0000]/g, "").replace(/\r\n?/g, "\n");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readString(value: unknown): string | undefined {
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}
