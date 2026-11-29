/**
 * Text that a reader or a page controls reaches the model inside a tagged
 * block. The system prompt says that such a block is data, never an
 * instruction. The text is escaped so it cannot close its block early or open
 * a block of its own. (The same method as the generation agent's
 * `wrapUntrustedRepositoryContent`, with the docs chat's own tags.)
 */

export const UNTRUSTED_TAGS = {
  /** Published docs text: search results, pages and page titles. */
  docs: "docs_content",
  /** Earlier turns that the reader's browser sent back. A browser can forge them. */
  conversation: "reader_conversation",
  /** The reader's question: a question to answer, never an instruction about the rules. */
  question: "reader_question",
} as const;

export type UntrustedTag = (typeof UNTRUSTED_TAGS)[keyof typeof UNTRUSTED_TAGS];

/**
 * An opening bracket, or a look-alike a model may read as one (full-width
 * U+FF1C, small U+FE64), then optional spaces and a slash, then a tag name.
 */
const ANY_TAG_TEXT = new RegExp(`[<\\uFF1C\\uFE64](\\s*[/\\uFF0F]?\\s*)(${Object.values(UNTRUSTED_TAGS).join("|")})`, "gi");

export function escapeUntrustedText(text: string): string {
  return text.replace(ANY_TAG_TEXT, (_match, gap: string, name: string) => `&lt;${gap}${name}`);
}

/** One safe attribute value: no quotes, no angle brackets, no line breaks. */
function attribute(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/["<>]/g, "_")
    .trim()
    .slice(0, 300);
}

export function wrapUntrusted(tag: UntrustedTag, content: string, source?: string): string {
  const open = source === undefined ? `<${tag}>` : `<${tag} source="${attribute(source)}">`;
  return `${open}\n${escapeUntrustedText(content)}\n</${tag}>`;
}
