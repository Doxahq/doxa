import type { Scope } from "./blocks/page-converter";
import { decodePath } from "./links";
import { readModules, type PageModules } from "./markdown/modules";
import { dirname, isMarkdownPath, joinPath, type Repository } from "./repository";
import { cleanSource } from "./text";

/** Reads what a Mintlify page imports: snippet files and text values. */
export class SnippetReader {
  private readonly modules = new Map<string, PageModules>();
  private readonly repository: Repository;
  private readonly docsPath: string;

  constructor(repository: Repository, docsPath: string) {
    this.repository = repository;
    this.docsPath = docsPath;
  }

  /** The names of a file, and its text without the JavaScript lines. */
  read(source: string, file: string): { body: string; scope: Scope } {
    const modules = readModules(source);
    const values = new Map(modules.values);
    const components = new Map<string, string>();
    for (const [name, path] of modules.defaultImports) {
      const found = this.findFile(path, file);
      if (found && isMarkdownPath(found)) components.set(name, found);
    }
    for (const [local, { file: path, name }] of modules.namedImports) {
      const found = this.findFile(path, file);
      const value = found ? this.modulesOf(found).values.get(name) : undefined;
      if (value !== undefined) values.set(local, value);
    }
    return { body: modules.body, scope: { values, components } };
  }

  private modulesOf(path: string): PageModules {
    let modules = this.modules.get(path);
    if (!modules) {
      modules = readModules(cleanSource(this.repository.files.get(path) ?? ""));
      this.modules.set(path, modules);
    }
    return modules;
  }

  private findFile(path: string, file: string): string | undefined {
    for (const folder of path.startsWith("/") ? [this.docsPath, ""] : [dirname(file), this.docsPath]) {
      const joined = joinPath(folder, decodePath(path));
      const found = joined === null ? undefined : this.repository.findFile(joined);
      if (found) return found;
    }
    return undefined;
  }
}
