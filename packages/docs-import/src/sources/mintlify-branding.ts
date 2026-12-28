import type { ImportReport } from "../report";
import { basename, joinPath, type Repository } from "../repository";
import { humanizeSlug, isRecord, readString } from "../text";
import type { ConvertedBranding } from "../types";

export function readBranding(repository: Repository, root: string, configPath: string, config: Record<string, unknown>, report: ImportReport): ConvertedBranding {
  const colors = isRecord(config.colors) ? config.colors : {};
  const logo = isRecord(config.logo) ? config.logo : { light: config.logo, dark: config.logo };
  const favicon = isRecord(config.favicon) ? (config.favicon.light ?? config.favicon.dark) : config.favicon;
  const file = (value: unknown): string | undefined => {
    const path = readString(value);
    if (!path || /^https?:/i.test(path)) return undefined;
    const joined = joinPath(root, path.replace(/[?#].*$/, ""));
    const found = joined === null ? undefined : repository.findFile(joined);
    if (found && /\.(?:png|jpe?g|gif|webp|svg)$/i.test(found) && repository.images.has(found)) return found;
    report.skipped.add({
      sourcePath: configPath,
      href: null,
      detail: path,
      message: found ? "Doxa does not support this image type. Add a PNG or SVG in the site settings." : "This branding image does not exist in the source.",
    });
    return undefined;
  };
  const description = readString(config.description);
  const primaryColor = hexColor(colors.primary);
  // Mintlify uses the `light` color on its dark theme.
  const primaryColorDark = hexColor(colors.light);
  const [logoLight, logoDark, icon] = [file(logo.light), file(logo.dark), file(favicon)];
  return {
    name: readString(config.name) ?? humanizeSlug(basename(repository.name) || "Docs"),
    ...(description ? { description } : {}),
    ...(primaryColor ? { primaryColor } : {}),
    ...(primaryColorDark ? { primaryColorDark } : {}),
    ...(logoLight ? { logoLight } : {}),
    ...(logoDark ? { logoDark } : {}),
    ...(icon ? { favicon: icon } : {}),
  };
}

function hexColor(value: unknown): string | undefined {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(readString(value) ?? "")?.[1]?.toLowerCase();
  if (!digits) return undefined;
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits}`;
}
