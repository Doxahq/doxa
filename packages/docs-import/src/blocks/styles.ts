import { inlineComponent, isPhrasing, stringProp, type MdNode, type Props } from "../markdown/nodes";
import type { ImageOptions } from "@doxahq/mdx-runtime";

type Declarations = ReadonlyMap<string, string>;

/** The CSS of a `style` prop: a text in HTML, and an object in JSX. Names come back in the CSS form. */
export function readStyle(props: Props | undefined): Declarations {
  const value = props && Object.hasOwn(props, "style") ? props.style : undefined;
  const source = typeof value === "object" ? value.code : typeof value === "string" ? value : "";
  const declarations = new Map<string, string>();
  for (const match of source.slice(0, 2_000).matchAll(/(?:^|[;,{\s"'])([a-zA-Z-]{1,40})["']?\s*:\s*(?:"([^"]*)"|'([^']*)'|([^;,}"']+))/g)) {
    const name = match[1]!.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    declarations.set(name, (match[2] ?? match[3] ?? match[4] ?? "").trim().toLowerCase());
  }
  return declarations;
}

export function classNames(props: Props | undefined): string[] {
  return (stringProp(props, "className") ?? stringProp(props, "class") ?? "").split(/\s+/).filter(Boolean);
}

/** The size, place and color mode that the source gives an image. */
export function readImageOptions(props: Props | undefined): ImageOptions {
  const style = readStyle(props);
  const classes = classNames(props);
  const width = readWidth(stringProp(props, "width")) ?? readWidth(style.get("width")) ?? readWidth(style.get("max-width")) ?? widthOfClass(classes);
  const zoom = readZoom(style.get("zoom"));
  const align = readAlign(props);
  const theme = readTheme(classes);
  return {
    ...(width !== undefined ? { width } : {}),
    ...(zoom !== undefined ? { zoom } : {}),
    ...(align ? { align } : {}),
    ...(theme ? { theme } : {}),
    // GitBook writes this on an icon that stands in a line of text.
    ...(stringProp(props, "data-size") === "line" ? { inline: true as const, width: width ?? 20 } : {}),
  };
}

function readWidth(value: string | undefined): ImageOptions["width"] {
  const match = /^(\d{1,4})(?:\.\d+)?(px|%|rem|em)?$/.exec(value ?? "");
  if (!match) return undefined;
  const size = Number(match[1]) * (match[2]?.endsWith("em") ? 16 : 1);
  if (size < 1) return undefined;
  return match[2] === "%" ? `${Math.min(100, size)}%` : Math.min(4_000, size);
}

function readZoom(value: string | undefined): number | undefined {
  const match = /^(\d{1,3}(?:\.\d+)?)(%)?$/.exec(value ?? "");
  const zoom = match ? Math.round(Number(match[1]) * (match[2] ? 1 : 100)) : 0;
  return zoom >= 1 && zoom <= 400 && zoom !== 100 ? zoom : undefined;
}

/** `w-64`, `w-1/2` and `w-[300px]` of Tailwind, which Mintlify pages use. */
function widthOfClass(classes: readonly string[]): ImageOptions["width"] {
  for (const name of classes) {
    const fraction = /^w-(\d{1,2})\/(\d{1,2})$/.exec(name);
    if (fraction && Number(fraction[2]) > 0) return `${Math.min(100, Math.round((Number(fraction[1]) / Number(fraction[2])) * 100))}%`;
    if (name === "w-full") return "100%";
    const steps = /^w-(\d{1,3})$/.exec(name);
    if (steps && Number(steps[1]) > 0) return Number(steps[1]) * 4;
    const exact = /^w-\[([^\]]+)\]$/.exec(name);
    if (exact) return readWidth(exact[1]);
  }
  return undefined;
}

/** Where a tag puts its content. */
export function readAlign(props: Props | undefined): "left" | "center" | "right" | undefined {
  const style = readStyle(props);
  const classes = classNames(props);
  const value = stringProp(props, "align")?.toLowerCase() ?? style.get("text-align");
  if (value === "center" || value === "right" || value === "left") return value;
  if (/^0?\s?auto$/.test(style.get("margin") ?? "") || (style.get("margin-left") === "auto" && style.get("margin-right") === "auto")) return "center";
  if (style.get("justify-content") === "center") return "center";
  return classes.some((name) => /^(?:mx-auto|text-center|justify-center|items-center)$/.test(name)) ? "center" : undefined;
}

/** Mintlify pages show two copies of a picture, one for each color mode. */
function readTheme(classes: readonly string[]): "light" | "dark" | undefined {
  if (classes.includes("dark:hidden")) return "light";
  return classes.includes("hidden") && classes.some((name) => /^dark:(?!hidden$)/.test(name)) ? "dark" : undefined;
}

const HUES: readonly (readonly [number, string])[] = [
  [12, "red"], [40, "orange"], [68, "yellow"], [165, "green"], [250, "blue"], [295, "purple"], [340, "pink"], [360, "red"],
];

const COLOR_NAMES: Readonly<Record<string, string>> = {
  gray: "gray", grey: "gray", slategray: "gray", silver: "gray", red: "red", crimson: "red", darkred: "red", firebrick: "red", tomato: "red",
  orange: "orange", darkorange: "orange", coral: "orange", yellow: "yellow", gold: "yellow", amber: "yellow", green: "green", darkgreen: "green", lime: "green",
  limegreen: "green", seagreen: "green", teal: "green", success: "green", blue: "blue", navy: "blue", royalblue: "blue", dodgerblue: "blue", steelblue: "blue",
  cyan: "blue", purple: "purple", violet: "purple", indigo: "purple", pink: "pink", magenta: "pink", hotpink: "pink", fuchsia: "pink",
  warning: "orange", danger: "red", error: "red", info: "blue",
};

/** The Doxa color nearest to a CSS color. Undefined for black and white: those are the text and the page. */
export function doxaColor(value: string | undefined): string | undefined {
  const name = value?.trim().toLowerCase() ?? "";
  if (Object.hasOwn(COLOR_NAMES, name)) return COLOR_NAMES[name];
  const rgb = readRgb(name);
  if (!rgb) return undefined;
  const [red, green, blue] = rgb as [number, number, number];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const spread = max - min;
  if (spread < 30) return max < 60 || min > 215 ? undefined : "gray";
  const hue = max === red ? ((green - blue) / spread + 6) % 6 : max === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return HUES.find(([end]) => hue * 60 <= end)?.[1];
}

function readRgb(value: string): number[] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(value)?.[1];
  if (hex) {
    const digits = hex.length === 3 ? [...hex].map((digit) => digit + digit) : hex.match(/../g)!;
    return digits.map((digit) => parseInt(digit, 16));
  }
  const parts = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(value);
  return parts ? parts.slice(1, 4).map(Number) : null;
}

export interface TextLook {
  color?: string | undefined;
  background?: string | undefined;
  underline?: boolean;
}

/** The look that the tag of a text gives it, without what the Doxa theme decides. */
export function readTextLook(props: Props | undefined): TextLook {
  const style = readStyle(props);
  return {
    color: doxaColor(style.get("color") ?? stringProp(props, "color")),
    background: doxaColor(style.get("background-color") ?? style.get("background")),
    underline: /underline/.test(style.get("text-decoration") ?? "") || classNames(props).includes("underline"),
  };
}

/** Text with its look. Blocks and text without a look come back as they are. */
export function withTextLook(children: MdNode[], { color, background, underline }: TextLook): MdNode[] {
  if (children.length === 0 || !children.every(isPhrasing) || (!color && !background && !underline)) return children;
  return [inlineComponent("TextStyle", { color, background, underline: underline || undefined }, children)];
}
