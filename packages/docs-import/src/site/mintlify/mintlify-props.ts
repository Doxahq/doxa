import { stringPropOf, textOf, type CompiledElement, type CompiledEntry } from "./compiled-tree";
import { isGeneratedId } from "./slug";

/** Mintlify draws `<img>` and `<iframe>` with its own components. The author wrote the HTML tag. */
const RENAMES: Readonly<Record<string, string>> = { OptimizedImage: "img", OptimizedFrame: "iframe" };

/**
 * Mintlify builds the Tailwind classes of a page with the prefix `mint-`:
 * `dark:hidden` becomes `dark:mint-hidden`, `-mt-2` becomes `-mint-mt-2`.
 */
const MINT_CLASS_PREFIX = /(^|[\s:!])(-?)mint-/g;

/** Props that Mintlify adds to an image when it builds the site. */
const IMAGE_BUILD_PROPS = new Set(["data-og-width", "data-og-height", "data-path", "data-optimize", "data-opv", "srcset"]);

/** The name that the author wrote. */
export function authorName(element: CompiledElement): string {
  return (element.kind === "component" ? RENAMES[element.name] : undefined) ?? element.name;
}

/**
 * The props that the author wrote: without the ones that Mintlify adds when it
 * builds the site, such as the anchor of a title and the sizes of an image,
 * and with the classes as the author wrote them.
 */
export function authorProps(element: CompiledElement): CompiledEntry[] {
  const props = element.props;
  const ogWidth = stringPropOf(element, "data-og-width");
  const ogHeight = stringPropOf(element, "data-og-height");
  return props
    .filter(({ key, value }) => {
      if (key === "numberOfLines" || IMAGE_BUILD_PROPS.has(key)) return false;
      if (value.kind !== "string") return true;
      if (key === "width" && ogWidth !== undefined) return value.value !== ogWidth;
      if (key === "height" && ogHeight !== undefined) return value.value !== ogHeight;
      if (key === "id") return value.value !== "" && !isBuildId(element, value.value);
      return true;
    })
    .map((entry) => (entry.key === "className" && entry.value.kind === "string" ? { ...entry, value: { kind: "string", value: authorClasses(entry.value.value) } } : entry));
}

/** The classes as the author wrote them: `mint-block dark:mint-hidden` → `block dark:hidden`. */
function authorClasses(classes: string): string {
  return classes.replace(MINT_CLASS_PREFIX, "$1$2");
}

function isBuildId(element: CompiledElement, id: string): boolean {
  const title = stringPropOf(element, "title");
  const name = stringPropOf(element, "name");
  if (title !== undefined && isGeneratedId(id, title)) return true;
  if (name !== undefined && isGeneratedId(id, name, "param-")) return true;
  return element.name === "Heading" && isGeneratedId(id, textOf(element.children));
}
