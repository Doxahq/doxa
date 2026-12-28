/** One paragraph, title, cell or list item. */
export interface TextBlock {
  text: string;
  /** The pieces between the inline elements: a link, bold text, a tooltip. */
  parts: string[];
  isHeading?: boolean;
}

export interface PageLink {
  text: string;
  /** A path of the site without the site's own prefix, or the full URL of another site. */
  target: string;
}

/** What a reader gets from one page, in the same form for the live page and the Doxa page. */
export interface PageFacts {
  blocks: TextBlock[];
  code: string[];
  links: PageLink[];
  /** File names without folder and extension, reduced by `squash`. */
  images: Map<string, string>;
  /** The same names for the small pictures of cards. No difference is reported for them. */
  icons: Set<string>;
  /** Videos and embedded pages. */
  media: string[];
  /** All text that the page holds, reduced by `squash`: also labels and menus that are not a block. */
  text: string;
  /** All code, without white space. */
  codeText: string;
  /**
   * The raw text in the scripts and templates of the page. The newest Mintlify
   * pages keep the content of a closed tab only there, until the reader opens it.
   */
  hidden: string;
  /** True when the page describes an API endpoint, which each docs tool draws in its own way. */
  isEndpoint: boolean;
}

/**
 * Text without what a docs theme changes: letter case, spaces, punctuation,
 * typographic quotes. Letters, digits, currency and math signs stay.
 */
export function squash(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{Sc}+=%<>]+/gu, "");
}

export function squashCode(code: string): string {
  return code.replace(/[\s\u200B\uFEFF]+/g, "");
}

/** `/images/Set Up.png?w=100` → `setup`. Undefined for an image without a name of its own. */
export function imageName(url: string): { key: string; label: string } | undefined {
  if (/^data:/i.test(url)) return undefined;
  const file = decodeFully(innerImageUrl(url)).replace(/[?#].*$/s, "").split("/").pop() ?? "";
  const stem = file.replace(/\.[A-Za-z0-9]{2,5}$/, "");
  // Doxa adds a hash of the source path to the name.
  const key = asciiKey(stem.replace(/-[0-9a-f]{8}$/, ""));
  return key ? { key, label: file } : undefined;
}

/** Image services put the address of the file into a parameter. */
function innerImageUrl(url: string): string {
  const inner = /[?&]url=([^&]+)/.exec(url)?.[1];
  return inner ?? url;
}

function decodeFully(url: string): string {
  let decoded = url;
  for (let round = 0; round < 3 && /%[0-9a-f]{2}/i.test(decoded); round++) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      break;
    }
  }
  return decoded;
}

/** The rule of the stored asset names, without the hyphens. */
function asciiKey(name: string): string {
  return name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Collects text into blocks: inline elements join, block elements end the block. */
export class BlockWriter {
  readonly blocks: TextBlock[] = [];
  /** All text in reading order, with the words that are not a block. */
  readonly stream: string[] = [];
  private parts: string[] = [];

  add(text: string): void {
    if (text) this.parts.push(text);
  }

  /** Ends the running block. */
  flush(isHeading = false): void {
    const parts = this.parts.map((part) => part.replace(/\s+/g, " ")).filter((part) => part.trim());
    this.parts = [];
    const text = parts.join("").replace(/\s+/g, " ").trim();
    if (!text) return;
    this.blocks.push({ text, parts: parts.map((part) => part.trim()), ...(isHeading ? { isHeading } : {}) });
    this.stream.push(text);
  }

  /** Words that the page shows, but that say nothing when the other page lacks them. */
  addDetail(text: string): void {
    this.flush();
    this.stream.push(text);
  }

  addBlock(text: string): void {
    this.flush();
    this.add(text);
    this.flush();
  }
}
