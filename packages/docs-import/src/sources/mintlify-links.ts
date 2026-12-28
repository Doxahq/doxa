import type { ImportReport } from "../report";
import { isRecord, readString } from "../text";
import type { ConvertedLink, ConvertedSiteLinks } from "../types";
import type { MintlifySite } from "./mintlify";
import { addSidebarLinks, MAX_LINK_LABEL, MAX_NAVBAR_LINKS } from "./shared";

/** The limits of the Doxa site settings. */
const MAX_FOOTER_GROUPS = 6;
const MAX_GROUP_LINKS = 12;
const MAX_BUTTON_LABEL = 30;

const SOCIALS = ["x", "github", "linkedin", "discord", "youtube"] as const;

/** `resolve` gives the address of a page on the new site, or undefined when it does not exist. */
interface Options {
  site: MintlifySite;
  report: ImportReport;
  resolve: (path: string) => string | undefined;
}

/** The links around the pages: the navbar and the footer of `docs.json` and `mint.json`. */
export function readSiteLinks({ site, report, resolve }: Options): ConvertedSiteLinks {
  const { config, configPath, navigation } = site;
  const skip = (detail: string, message: string) => report.skipped.add({ sourcePath: configPath, href: null, detail, message });
  const readLink = (value: unknown, maxLabel = MAX_LINK_LABEL): ConvertedLink | undefined => {
    if (!isRecord(value)) return undefined;
    const target = readString(value.href) ?? readString(value.url);
    const label = readString(value.label) ?? readString(value.name) ?? readString(value.title) ?? target;
    if (!target || !label) return undefined;
    const isExternal = /^(?:https?:|mailto:)/i.test(target);
    const href = isExternal ? target : resolve(target);
    if (!href) {
      report.brokenLinks.add({ sourcePath: configPath, href: null, detail: target, message: "The navbar or the footer names a page that does not exist." });
      return undefined;
    }
    if (label.length > maxLabel) skip(label, `A label here can have ${maxLabel} characters, so its end was cut off.`);
    return { label: label.slice(0, maxLabel).trim(), href, ...(isExternal ? { newTab: true } : {}) };
  };
  const limited = (links: ConvertedLink[], limit: number, place: string): ConvertedLink[] => {
    for (const { label, href } of links.slice(limit)) skip(`${label}: ${href}`, `${place} can hold ${limit} links, so this one was left out.`);
    return links.slice(0, limit);
  };

  const navbar = isRecord(config.navbar) ? config.navbar : {};
  const own = [...records(navbar.links), ...records(config.topbarLinks)].flatMap((entry) => readLink(entry) ?? []);
  const links = addSidebarLinks(limited(own, MAX_NAVBAR_LINKS, "The navbar"), navigation.externalLinks, report, configPath);

  const button = isRecord(navbar.primary) ? navbar.primary : isRecord(config.topbarCtaButton) ? config.topbarCtaButton : undefined;
  const buttonTarget = readString(button?.href) ?? readString(button?.url);
  const isGithub = button?.type === "github" && /^https:/i.test(buttonTarget ?? "");
  const cta = button && !isGithub ? readLink(button.type === "discord" ? { label: "Discord", ...button } : button, MAX_BUTTON_LABEL) : undefined;

  const footer = isRecord(config.footer) ? config.footer : {};
  const socials: ConvertedSiteLinks["footer"]["socials"] = {};
  for (const [name, url] of [...readSocials(footer.socials), ...readSocials(config.footerSocials)]) {
    const key = SOCIALS.find((social) => social === (name === "twitter" ? "x" : name));
    if (key && /^https:/i.test(url)) socials[key] ??= url;
    else skip(`${name}: ${url}`, "The Doxa footer has no icon for this site, so the link was left out.");
  }
  const groups = records(footer.links).map((group) => ({
    title: (readString(group.header) ?? readString(group.title) ?? "Links").slice(0, MAX_LINK_LABEL),
    links: limited(records(group.items).flatMap((entry) => readLink(entry) ?? []), MAX_GROUP_LINKS, "A group of the footer"),
  }));
  for (const { title } of groups.slice(MAX_FOOTER_GROUPS)) skip(title, `The footer can hold ${MAX_FOOTER_GROUPS} groups, so this one was left out.`);

  const banner = isRecord(config.banner) ? readString(config.banner.content) : readString(config.banner);
  if (banner) skip(banner, "Doxa sites have no banner above the pages, so its text was left out.");

  return {
    navbar: {
      links,
      ...(cta ? { cta } : {}),
      ...(isGithub ? { github: buttonTarget! } : {}),
    },
    footer: { groups: groups.slice(0, MAX_FOOTER_GROUPS).filter((group) => group.links.length > 0), socials },
  };
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** `{ "x": "https://…" }`, or a list of `{ "type": "x", "url": "https://…" }` in older files. */
function readSocials(value: unknown): [string, string][] {
  const entries = isRecord(value) ? Object.entries(value) : records(value).map((entry): [unknown, unknown] => [entry.type, entry.url]);
  return entries.flatMap(([name, url]): [string, string][] => {
    const [key, target] = [readString(name), readString(url)];
    return key && target ? [[key.toLowerCase(), target]] : [];
  });
}
