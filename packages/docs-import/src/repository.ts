import type { ConvertInput } from "./types";

/** The files of the repository, with the lookups that links and images need. */
export class Repository {
  readonly name: string;
  readonly files: ReadonlyMap<string, string>;
  readonly images: ReadonlyMap<string, number>;
  /** The old URL path of each page that Doxa read from the live site (`ConvertInput.pageHrefs`). */
  readonly pageHrefs: ReadonlyMap<string, string>;
  private readonly lowerCase = new Map<string, string>();
  private readonly otherFiles: ReadonlySet<string>;
  private readonly folders = new Set<string>([""]);

  constructor(input: Pick<ConvertInput, "repository" | "files" | "images" | "otherFiles" | "pageHrefs">) {
    this.name = input.repository;
    this.files = new Map(Object.entries(input.files));
    this.images = new Map(Object.entries(input.images));
    this.pageHrefs = new Map(Object.entries(input.pageHrefs ?? {}));
    this.otherFiles = new Set(input.otherFiles);
    for (const path of [...this.files.keys(), ...this.images.keys()]) {
      this.lowerCase.set(path.toLowerCase(), path);
      for (let folder = dirname(path); folder && !this.folders.has(folder); folder = dirname(folder)) this.folders.add(folder);
    }
  }

  /** The exact path of a file, also when the link spells it in another case. */
  findFile(path: string): string | undefined {
    if (this.files.has(path) || this.images.has(path)) return path;
    return this.lowerCase.get(path.toLowerCase());
  }

  /** True for a file that the converter does not get, such as a script. */
  hasOtherFile(path: string): boolean {
    return this.otherFiles.has(path);
  }

  hasFolder(path: string): boolean {
    return this.folders.has(path);
  }

  /** Paths of the text files below a folder. The root is an empty string. */
  filesBelow(folder: string): string[] {
    return [...this.files.keys()].filter((path) => isBelow(path, folder));
  }
}

export function isBelow(path: string, folder: string): boolean {
  return folder === "" || path.startsWith(`${folder}/`);
}

export function dirname(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * Joins a relative path to a folder and resolves `.` and `..`. Null when the
 * path leaves the repository.
 */
export function joinPath(folder: string, relative: string): string | null {
  const parts = folder ? folder.split("/") : [];
  for (const part of relative.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  return parts.join("/");
}

export function isMarkdownPath(path: string): boolean {
  return /\.mdx?$/i.test(path);
}

export function withoutMarkdownExtension(path: string): string {
  return path.replace(/\.mdx?$/i, "");
}
