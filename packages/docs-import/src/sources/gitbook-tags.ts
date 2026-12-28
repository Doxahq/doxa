import { parse as parseYaml } from "yaml";
import type { Repository } from "../repository";
import type { PageTag } from "../site-plan";
import { cleanSource, isRecord, readString } from "../text";

/** The labels that GitBook shows above the title of a page, by the name that the pages use. */
export function readGitbookTags(repository: Repository, root: string): Map<string, PageTag> {
  const tags = new Map<string, PageTag>();
  const path = repository.findFile(`${root ? `${root}/` : ""}.gitbook/tags.yaml`);
  const source = path === undefined ? undefined : repository.files.get(path);
  if (source === undefined) return tags;
  let entries: unknown;
  try {
    entries = parseYaml(cleanSource(source), { uniqueKeys: false, logLevel: "silent" });
  } catch {
    return tags;
  }
  for (const entry of Array.isArray(entries) ? entries : []) {
    const name = isRecord(entry) ? readString(entry.tag) : undefined;
    if (!name) continue;
    tags.set(name, { label: readString(entry.label) ?? name, color: readString(entry.color), icon: readString(entry.icon) });
  }
  return tags;
}
