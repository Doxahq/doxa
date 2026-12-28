import { splitFences, splitInlineCode } from "../../markdown/scan";
import { decodeEntities } from "../../text";
import { relativePath } from "../site-files";
import { isGitbookFileUrl, type SpaceAddress } from "./space-address";

/** What the URL rewrite of one page needs to know. */
export interface PageUrlContext {
  /** The address of the `.md` copy of the page. Relative addresses resolve against it. */
  pageUrl: URL;
  /** The virtual path of the page file. */
  filePath: string;
  space: SpaceAddress;
  /** The virtual file of the page at a live path below the space, if the space has it. */
  fileOf(livePath: string): string | undefined;
  /** The token of an image that the import downloads, or null when there is no room for it. */
  imageToken(url: string): string | null;
}

const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg|avif|ico)$/i;
/** Marks a piece of inline code while the prose is rewritten. `cleanSource` took every NUL out of the page. */
const CODE_MARK = /\u0000(\d+)\u0000/g;

/**
 * Writes the addresses of a page the way a GitBook repository has them:
 * images that GitBook keeps become tokens, links to pages of the same space
 * become relative `.md` paths. Code and all other addresses stay as they are.
 */
export function rewritePageUrls(markdown: string, context: PageUrlContext): string {
  return splitFences(markdown)
    .map((span) => (span.code ? span.text : rewriteProse(span.text, context)))
    .join("");
}

function rewriteProse(prose: string, context: PageUrlContext): string {
  const code: string[] = [];
  const masked = splitInlineCode(prose)
    .map((part) => {
      if (!part.code) return part.text;
      code.push(part.text);
      return `\u0000${code.length - 1}\u0000`;
    })
    .join("");
  const rewritten = rewriteHtml(rewriteDefinitions(rewriteMarkdownLinks(rewriteContentRefs(masked, context), context), context), context);
  return rewritten.replace(CODE_MARK, (_mark, index: string) => code[Number(index)] ?? "");
}

const LABEL = String.raw`(?:[^\[\]\\\n]|\\.|\[(?:[^\[\]\\\n]|\\.){0,500}\]){0,1000}`;
const TARGET = String.raw`<[^<>\n]{1,2000}>|[^\s()<>]{1,2000}(?:\([^\s()]{0,200}\)[^\s()<>]{0,200})?`;
const TITLE = String.raw`(?:[ \t]+(?:"[^"\n]{0,500}"|'[^'\n]{0,500}'))?`;
const MARKDOWN_LINK = new RegExp(String.raw`(!?)\[(${LABEL})\]\([ \t]*(${TARGET})(${TITLE})[ \t]*\)`, "g");

/** `[label](url)` and `![alt](url)`. The label of a link can hold an image. */
function rewriteMarkdownLinks(prose: string, context: PageUrlContext): string {
  return prose.replace(MARKDOWN_LINK, (_match, bang: string, label: string, target: string, title: string) => {
    const raw = target.startsWith("<") ? target.slice(1, -1) : target;
    const url = bang ? imageUrl(raw, context) : linkUrl(raw, context);
    const written = url === raw ? target : /[\s()<>]/.test(url) ? `<${url}>` : url;
    const text = bang ? label : rewriteMarkdownLinks(label, context);
    return `${bang}[${text}](${written}${title})`;
  });
}

/** `[id]: url` lines. */
function rewriteDefinitions(prose: string, context: PageUrlContext): string {
  return prose.replace(/^([ \t]{0,3}\[[^\]\n]{1,500}\]:[ \t]*)(<[^<>\n]{1,2000}>|\S{1,2000})/gm, (_match, start: string, target: string) => {
    const raw = target.startsWith("<") ? target.slice(1, -1) : target;
    const url = linkUrl(raw, context);
    return `${start}${url === raw ? target : url}`;
  });
}

/** `<img src>`, `<source srcset>` and `<a href>`, as GitBook writes figures, pictures and cards. */
function rewriteHtml(prose: string, context: PageUrlContext): string {
  return prose.replace(/<(img|source|a)\b[^<>]{0,8000}>/gi, (tag, name: string) => {
    const element = name.toLowerCase();
    return tag.replace(/(\s(src|srcset|href)=)("([^"]*)"|'([^']*)')/gi, (attribute, start: string, attributeName: string, _quoted, double?: string, single?: string) => {
      const kind = attributeName.toLowerCase();
      const value = double ?? single ?? "";
      const quote = double === undefined ? "'" : '"';
      if (element === "img" && kind === "src") return `${start}${quote}${htmlValue(value, imageUrl(decodeEntities(value), context))}${quote}`;
      if (element === "source" && kind === "srcset") return `${start}${quote}${rewriteSrcset(value, context)}${quote}`;
      if (element === "a" && kind === "href") return `${start}${quote}${htmlValue(value, linkUrl(decodeEntities(value), context))}${quote}`;
      return attribute;
    });
  });
}

/** The old text when nothing changed, so the entities of an untouched address stay. */
function htmlValue(old: string, url: string): string {
  return url === decodeEntities(old) ? old : url.replace(/&/g, "&#x26;").replace(/"/g, "&#x22;");
}

function rewriteSrcset(value: string, context: PageUrlContext): string {
  const decoded = decodeEntities(value);
  const rewritten = decoded.replace(/(^|,)(\s*)([^\s,]+)/g, (_match, comma: string, space: string, url: string) => `${comma}${space}${imageUrl(url, context)}`);
  return rewritten === decoded ? value : rewritten;
}

/**
 * A link block, `{% content-ref url="…" %}`, links like a link. GitBook can
 * write `/pages/<id>` there, which means nothing outside GitBook: the block
 * then takes the address of the link inside it.
 */
function rewriteContentRefs(prose: string, context: PageUrlContext): string {
  return prose.replace(
    /(\{%[ \t]*content-ref[ \t]+url=")([^"\n]{1,2000})("[ \t]*%\})(\s{0,20}\[[^\]\n]{0,500}\]\(([^\s()<>]{1,2000})\))?/g,
    (_match, start: string, url: string, end: string, inner: string | undefined, innerTarget: string | undefined) => {
      const target = innerTarget && /^\/pages\/[A-Za-z0-9_-]{1,100}$/.test(url) ? innerTarget : url;
      return `${start}${linkUrl(target, context)}${end}${inner ?? ""}`;
    },
  );
}

function imageUrl(raw: string, context: PageUrlContext): string {
  const url = absolute(raw, context.pageUrl);
  if (!url || !isGitbookFileUrl(url, context.space)) return raw;
  return context.imageToken(url.href) ?? raw;
}

/** A link to a page of the space becomes the relative path of its file. A link to an image file of GitBook is an image. */
function linkUrl(raw: string, context: PageUrlContext): string {
  if (raw.startsWith("#")) return raw;
  const url = absolute(raw, context.pageUrl);
  if (!url) return raw;
  if (isGitbookFileUrl(url, context.space) && IMAGE_FILE.test(safeDecode(url.pathname))) {
    const token = context.imageToken(url.href);
    if (token) return token;
  }
  const livePath = context.space.pathOf(url);
  if (livePath === null) return raw;
  const file = context.fileOf(livePath);
  if (!file) return raw;
  return `${relativePath(context.filePath, file)}${url.hash}`;
}

function absolute(raw: string, base: URL): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4_000 || trimmed.includes("\u0000") || /^(?:data|blob|javascript|mailto|tel):/i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
