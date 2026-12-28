import { OPERATION_METHODS } from "../openapi/spec";
import { isRecord, readString } from "../text";

/** One entry of the Mintlify navigation, in one shape for all of its kinds of menus. */
export type MintlifyItem =
  | { kind: "page"; path: string }
  /** `root` is the page that the title of the group opens. */
  | { kind: "group"; title: string; root?: string; items: MintlifyItem[]; isHidden: boolean }
  /** One operation, or all of a spec when `operation` is missing. */
  | { kind: "openapi"; source: string; directory?: string; operation?: { method: string; path: string } };

export interface MintlifyTab {
  title?: string;
  items: MintlifyItem[];
}

export interface MintlifyNavigation {
  tabs: MintlifyTab[];
  /** Menu entries that open another site. */
  externalLinks: { title: string; url: string }[];
  /** Languages and versions that the reader can switch to. Doxa shows one. */
  otherLanguages: { name: string; pages: string[] }[];
  otherVersions: { name: string; pages: string[] }[];
  /** Groups and menus that have an icon of their own. */
  iconCount: number;
}

/** Where the operations of a menu come from. An entry without its own spec takes the one above it. */
interface SpecSetting {
  source: string;
  directory?: string;
}

const CONTAINERS = ["products", "tabs", "dropdowns", "anchors", "menu"] as const;
const MAX_DEPTH = 12;
const OPERATION = new RegExp(`^(?:(\\S+)\\s+)?(${OPERATION_METHODS})\\s+(\\/\\S*)$`, "i");

export function readNavigation(config: Record<string, unknown>): MintlifyNavigation {
  const reader = new NavigationReader();
  const spec = readSpec(isRecord(config.api) ? config.api.openapi : undefined) ?? readSpec(config.openapi);
  const tabs = Array.isArray(config.navigation)
    ? reader.readOldNavigation(config, config.navigation, spec)
    : reader.readTabs(isRecord(config.navigation) ? config.navigation : {}, spec);
  const { externalLinks, otherLanguages, otherVersions, iconCount } = reader;
  return { tabs: tabs.filter((tab) => tab.items.length > 0), externalLinks, otherLanguages, otherVersions, iconCount };
}

/** Every spec that the config names in `api.openapi` and `openapi`: a path or a URL, a list of them, or `{ source }`. */
export function configuredSpecSources(config: Record<string, unknown>): string[] {
  const { api, openapi } = config;
  const settings = [isRecord(api) ? api.openapi : undefined, openapi].flatMap((value) => (Array.isArray(value) ? value : [value]));
  return settings.flatMap((value) => readSpec(value)?.source ?? []);
}

export function readSpec(value: unknown): SpecSetting | undefined {
  if (Array.isArray(value)) return readSpec(value[0]);
  const source = isRecord(value) ? readString(value.source) : readString(value);
  if (!source) return undefined;
  const directory = isRecord(value) ? readString(value.directory) : undefined;
  return { source, ...(directory ? { directory } : {}) };
}

class NavigationReader {
  readonly externalLinks: MintlifyNavigation["externalLinks"] = [];
  readonly otherLanguages: MintlifyNavigation["otherLanguages"] = [];
  readonly otherVersions: MintlifyNavigation["otherVersions"] = [];
  iconCount = 0;

  readTabs(node: Record<string, unknown>, spec: SpecSetting | undefined, depth = 0): MintlifyTab[] {
    if (depth > MAX_DEPTH) return [];
    const inherited = readSpec(node.openapi) ?? spec;
    const variant = this.pickVariant(node);
    const own = this.readItems({ ...withoutContainers(node) }, inherited, depth + 1);
    const tabs: MintlifyTab[] = own.length > 0 ? [{ items: own }] : [];
    if (variant) tabs.push(...this.readTabs(variant, inherited, depth + 1));
    for (const key of CONTAINERS) {
      for (const entry of records(node[key])) {
        const title = titleOf(entry);
        const items = this.readItems(entry, inherited, depth + 1);
        if (items.length > 0) tabs.push({ title, items });
        else this.addExternalLink(title, entry);
      }
    }
    if (isRecord(node.global)) tabs.push(...this.readTabs(node.global, inherited, depth + 1));
    return tabs;
  }

  /** Everything below one entry. Menus in a menu become groups. */
  private readItems(node: Record<string, unknown>, spec: SpecSetting | undefined, depth: number): MintlifyItem[] {
    if (depth > MAX_DEPTH) return [];
    const ownSpec = readSpec(node.openapi);
    const inherited = ownSpec ?? spec;
    const items: MintlifyItem[] = [];
    for (const entry of asArray(node.pages)) items.push(...this.readPage(entry, inherited, depth));
    for (const entry of asArray(node.groups)) items.push(...this.readPage(entry, inherited, depth));
    const variant = this.pickVariant(node);
    if (variant) items.push(...this.readItems(variant, inherited, depth + 1));
    for (const key of CONTAINERS) {
      for (const entry of records(node[key])) {
        const title = titleOf(entry);
        const inner = this.readItems(entry, inherited, depth + 1);
        if (inner.length > 0) items.push({ kind: "group", title, items: inner, isHidden: entry.hidden === true });
        else this.addExternalLink(title, entry);
      }
    }
    if (items.length > 0 && node.icon) this.iconCount += 1;
    if (items.length === 0 && Array.isArray(node.openapi)) return node.openapi.flatMap((entry) => specItem(readSpec(entry)));
    return items.length === 0 ? specItem(ownSpec) : items;
  }

  private readPage(entry: unknown, spec: SpecSetting | undefined, depth: number): MintlifyItem[] {
    if (typeof entry === "string") {
      const path = entry.trim();
      if (/^https?:/i.test(path)) this.externalLinks.push({ title: path, url: path });
      if (!path || /^https?:/i.test(path)) return [];
      const operation = OPERATION.exec(path);
      if (!operation) return [{ kind: "page", path }];
      const source = operation[1] ?? spec?.source;
      if (!source) return [];
      return [{
        kind: "openapi",
        source,
        ...(spec?.directory ? { directory: spec.directory } : {}),
        operation: { method: operation[2]!.toUpperCase(), path: operation[3]! },
      }];
    }
    if (!isRecord(entry)) return [];
    const items = this.readItems(entry, spec, depth + 1);
    const title = readString(entry.group);
    const root = readString(entry.root);
    if (items.length === 0 && !root) this.addExternalLink(titleOf(entry), entry);
    if (!title || (items.length === 0 && !root)) return items;
    return [{ kind: "group", title, ...(root ? { root } : {}), items, isHidden: entry.hidden === true }];
  }

  private addExternalLink(title: string, entry: Record<string, unknown>): void {
    const url = readString(entry.href) ?? readString(entry.url);
    if (url && /^(?:https?:|mailto:)/i.test(url)) this.externalLinks.push({ title, url });
  }

  /** The default language and version. The others go to the report. */
  private pickVariant(node: Record<string, unknown>): Record<string, unknown> | null {
    for (const [key, name, others] of [["languages", "language", this.otherLanguages], ["versions", "version", this.otherVersions]] as const) {
      const variants = records(node[key]);
      if (variants.length === 0) continue;
      const english = key === "languages" ? variants.find((variant) => variant.language === "en") : undefined;
      const picked = variants.find((variant) => variant.default === true) ?? english ?? variants[0]!;
      for (const variant of variants) {
        if (variant !== picked) others.push({ name: readString(variant[name]) ?? "", pages: pagesOf(new NavigationReader().readItems(variant, undefined, 0)) });
      }
      return picked;
    }
    return null;
  }

  /** The list of groups in `mint.json`. A tab or an anchor owns the pages below its URL. */
  readOldNavigation(config: Record<string, unknown>, navigation: unknown[], spec: SpecSetting | undefined): MintlifyTab[] {
    const versions = asArray(config.versions).flatMap((entry) => readString(isRecord(entry) ? (entry.name ?? entry.version) : entry) ?? []);
    const defaultVersion = versions[0];
    const primary = isRecord(config.primaryTab) ? readString(config.primaryTab.name) : undefined;
    const main: MintlifyTab = { ...(primary ? { title: primary } : {}), items: [] };
    const owners: { tab: MintlifyTab; prefix: string }[] = [];
    for (const entry of [...records(config.tabs), ...records(config.anchors)]) {
      const url = readString(entry.url);
      if (!url || /^(?:https?:|mailto:)/i.test(url)) {
        this.addExternalLink(titleOf(entry), entry);
        continue;
      }
      const tab: MintlifyTab = { title: titleOf(entry), items: specItem(readSpec(entry.openapi)) };
      owners.push({ tab, prefix: `${url.replace(/^\/+|\/+$/g, "")}/` });
    }
    owners.sort((a, b) => b.prefix.length - a.prefix.length);
    for (const entry of navigation) {
      const items = this.readPage(entry, spec, 0);
      const version = isRecord(entry) ? readString(entry.version) : undefined;
      const pages = pagesOf(items);
      if (version && defaultVersion && version !== defaultVersion) {
        const known = this.otherVersions.find((other) => other.name === version);
        if (known) known.pages.push(...pages);
        else this.otherVersions.push({ name: version, pages });
        continue;
      }
      const owner = pages.length > 0 ? owners.find(({ prefix }) => pages.every((page) => `${page.replace(/^\/+/, "")}/`.startsWith(prefix))) : undefined;
      (owner?.tab ?? main).items.push(...items);
    }
    const order = [...records(config.tabs), ...records(config.anchors)].map(titleOf);
    return [main, ...owners.map(({ tab }) => tab).sort((a, b) => order.indexOf(a.title!) - order.indexOf(b.title!))];
  }
}

export function pagesOf(items: readonly MintlifyItem[]): string[] {
  return items.flatMap((item) => (item.kind === "page" ? [item.path] : item.kind === "group" ? [...(item.root ? [item.root] : []), ...pagesOf(item.items)] : []));
}

function specItem(spec: SpecSetting | undefined): MintlifyItem[] {
  return spec ? [{ kind: "openapi", ...spec }] : [];
}

function titleOf(entry: Record<string, unknown>): string {
  const names = [entry.tab, entry.anchor, entry.dropdown, entry.product, entry.item, entry.group, entry.version, entry.language, entry.name, entry.title];
  return names.map(readString).find(Boolean) ?? "Pages";
}

function withoutContainers(node: Record<string, unknown>): Record<string, unknown> {
  const { pages, groups, openapi } = node;
  const hasMenus = [...CONTAINERS, "languages", "versions"].some((key) => Array.isArray(node[key]));
  return { pages, groups, ...(hasMenus ? {} : { openapi }) };
}

function records(value: unknown): Record<string, unknown>[] {
  return asArray(value).filter(isRecord);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
