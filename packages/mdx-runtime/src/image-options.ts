/**
 * How a page image is drawn, written at the end of its address:
 * `![Logo](/assets/logo.png#width=240,align=center)`. Markdown has no place
 * for a size, and a browser never sends this part to the server. A reader that
 * does not know the options draws the image as before, at the full width.
 */
export interface ImageOptions {
  /** Pixels, a percentage of the text column, or `auto` for the size of the file. */
  width?: number | `${number}%` | "auto";
  /** Percent of the size of the file. */
  zoom?: number;
  align?: "left" | "center" | "right";
  /** In the line of text, such as a small icon in a sentence. */
  inline?: true;
  /** Shown only in this color mode. */
  theme?: "light" | "dark";
}

const MAX_WIDTH = 4_000;
const MAX_ZOOM = 400;

/** Splits the options from an image address. An address without valid options comes back as it is. */
export function splitImageOptions(url: string): { url: string; options: ImageOptions | null } {
  const hash = url.lastIndexOf("#");
  if (hash < 0) return { url, options: null };
  const options = parseImageOptions(url.slice(hash + 1));
  return options ? { url: url.slice(0, hash), options } : { url, options: null };
}

/** The address with its options. Options that say nothing are left out. */
export function withImageOptions(url: string, options: ImageOptions): string {
  const { width, zoom, align, inline, theme } = options;
  const parts = [
    ...(width !== undefined ? [`width=${String(width).replace("%", "%25")}`] : []),
    ...(zoom !== undefined ? [`zoom=${zoom}`] : []),
    ...(align ? [`align=${align}`] : []),
    ...(inline ? ["inline"] : []),
    ...(theme ? [`theme=${theme}`] : []),
  ];
  return parts.length > 0 ? `${url}#${parts.join(",")}` : url;
}

/** Every part must be an option. Else the fragment belongs to the address itself, as in `sprite.svg#icon`. */
function parseImageOptions(fragment: string): ImageOptions | null {
  const options: ImageOptions = {};
  for (const part of fragment.split(",")) {
    const [name, value = "", ...rest] = part.split("=");
    if (rest.length > 0 || !readOption(name, value, options)) return null;
  }
  return options;
}

function readOption(name: string, value: string, options: ImageOptions): boolean {
  switch (name) {
    case "width": {
      if (value === "auto") {
        options.width = "auto";
        return true;
      }
      const match = /^(\d{1,4})(%25|%)?$/.exec(value);
      const size = Number(match?.[1]);
      if (!match || size < 1 || size > (match[2] ? 100 : MAX_WIDTH)) return false;
      options.width = match[2] ? `${size}%` : size;
      return true;
    }
    case "zoom": {
      const zoom = /^\d{1,3}$/.test(value) ? Number(value) : 0;
      if (zoom < 1 || zoom > MAX_ZOOM) return false;
      options.zoom = zoom;
      return true;
    }
    case "align":
      if (value !== "left" && value !== "center" && value !== "right") return false;
      options.align = value;
      return true;
    case "inline":
      if (value) return false;
      options.inline = true;
      return true;
    case "theme":
      if (value !== "light" && value !== "dark") return false;
      options.theme = value;
      return true;
    default:
      return false;
  }
}

/** The props that draw an image with its options. An image without options gets none. */
export function imageOptionProps(options: ImageOptions | null): {
  style?: Record<string, string>;
  className?: string;
} {
  if (!options) return {};
  const { width, zoom, align, inline, theme } = options;
  const style: Record<string, string> = {
    ...(width !== undefined || zoom !== undefined || inline
      ? { width: typeof width === "number" ? `${width}px` : (width ?? "auto"), maxWidth: "100%" }
      : {}),
    ...(zoom !== undefined ? { zoom: String(zoom / 100) } : {}),
    ...(align === "center" || align === "right" ? { marginLeft: "auto" } : {}),
    ...(align === "center" ? { marginRight: "auto" } : {}),
    ...(inline ? { display: "inline-block", marginTop: "0", marginBottom: "0", verticalAlign: "middle" } : {}),
  };
  // The class sets `display`, so the style must not: an inline style would win over it.
  if (theme) delete style.display;
  const shown = inline ? "inline-block" : "block";
  const className = theme === "light" ? `${shown} dark:hidden` : theme === "dark" ? `hidden dark:${shown}` : undefined;
  return {
    ...(Object.keys(style).length > 0 ? { style } : {}),
    ...(className ? { className } : {}),
  };
}
