/**
 * Converts real docs repositories and prints one line for each. Use it after a
 * change of the converter; it writes nothing into the repositories.
 *
 *   node scripts/run-corpus.mjs [options] <repository> [<repository> …]
 *
 * A repository is a folder, or a git directory (also a bare one: HEAD is read).
 * After a repository can come `@<docs folder>` and `=<sitemap file>#<site URL>`,
 * to compare the page addresses with the live site:
 *
 *   node scripts/run-corpus.mjs ../garden=garden_sitemap.xml#https://docs.garden.io
 *
 *   --out <folder>   write the converted pages and result.json of each repository
 *   --details <n>    print the n most frequent report lines of each list
 *   --jobs <n>       converters at the same time (default: half of the CPUs)
 *
 * Each repository runs in its own process with the limits of the import job:
 * 512 MB of heap, and no code from strings. It needs Node 24 or newer.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { availableParallelism } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = new URL("../src/", import.meta.url);
const UNKNOWN_IMAGE_BYTES = 1000;

// Node runs the TypeScript sources, but it does not guess the end of `./page` or `./presets`.
registerHooks({
  resolve(specifier, context, next) {
    if (!/^\.\.?\//.test(specifier) || /\.(?:[cm]?[jt]s|json)$/.test(specifier) || !/\.ts$/.test(context.parentURL ?? "")) return next(specifier, context);
    const file = fileURLToPath(new URL(specifier, context.parentURL));
    return next(existsSync(`${file}.ts`) ? `${specifier}.ts` : `${specifier}/index.ts`, context);
  },
});

if (process.send) runChild();
else await runAll(process.argv.slice(2));

function runChild() {
  process.once("message", async ({ input }) => {
    const { convertDocs } = await import(new URL("convert.ts", SOURCE));
    const { parseRuntimeMdx } = await import("@doxahq/mdx-runtime");
    const start = performance.now();
    const result = convertDocs(input);
    const milliseconds = performance.now() - start;
    const invalid = (result.ok ? result.site.pages : []).flatMap((page) => {
      try {
        parseRuntimeMdx(page.content);
        return [];
      } catch (error) {
        return [`${page.href}: ${error.message}`];
      }
    });
    process.send({ result, milliseconds, invalid, heap: process.memoryUsage().rss }, () => process.exit(0));
  });
}

async function runAll(args) {
  const { isConverterImageFile, isConverterTextFile } = await import(new URL("types.ts", SOURCE));
  const options = { out: null, details: 0, jobs: Math.max(1, Math.floor(availableParallelism() / 2)) };
  const targets = [];
  while (args.length > 0) {
    const arg = args.shift();
    if (arg === "--out") options.out = resolve(args.shift());
    else if (arg === "--details") options.details = Number(args.shift());
    else if (arg === "--jobs") options.jobs = Number(args.shift());
    else targets.push(readTarget(arg));
  }
  const rows = [];
  const queue = [...targets];
  await Promise.all(
    Array.from({ length: options.jobs }, async () => {
      for (let target = queue.shift(); target; target = queue.shift()) {
        const input = { repository: target.name, path: target.docsPath, ...readRepository(target.path, isConverterTextFile, isConverterImageFile) };
        rows.push(summarize(target, await convertInChild(input), options));
      }
    }),
  );
  rows.sort((a, b) => a.repository.localeCompare(b.repository));
  console.table(Object.fromEntries(rows.map(({ repository, details: _details, ...row }) => [repository, row])));
  for (const { repository, details } of rows) if (details.length > 0) console.log(`\n${repository}\n${details.join("\n")}`);
  if (rows.some((row) => row.invalid !== 0)) process.exitCode = 1;
}

function readTarget(argument) {
  const [, path, docsPath, sitemap, siteUrl] = /^(.*?)(?:@([^=]*))?(?:=(.*?)#(.*))?$/.exec(argument);
  return { path: resolve(path), name: basename(path).replace(/\.git$/, "").replace("_", "/"), docsPath: docsPath || null, sitemap, siteUrl };
}

function convertInChild(input) {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      ["--max-old-space-size=512", "--disallow-code-generation-from-strings", "--disable-proto=delete", fileURLToPath(import.meta.url)],
      { stdio: ["ignore", "ignore", "pipe", "ipc"], serialization: "advanced" },
    );
    let answer = null;
    let errors = "";
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.once("message", (message) => (answer = message));
    child.once("close", () => done(answer ?? { crash: errors.slice(-2_000) || "no answer" }));
    child.send({ input });
  });
}

function summarize({ name, sitemap, siteUrl }, answer, options) {
  if (answer.crash) return { repository: name, tool: "CRASH", invalid: -1, details: [answer.crash] };
  const { result, milliseconds, invalid, heap } = answer;
  const time = `${(milliseconds / 1000).toFixed(1)}s`;
  if (!result.ok) return { repository: name, tool: result.code, invalid: 0, time, details: [result.message] };
  const { site } = result;
  const { report } = site;
  if (options.out) writeSite(join(options.out, name.replace("/", "_")), site);
  const live = sitemap ? compareUrls(site, readFileSync(sitemap, "utf8"), siteUrl) : null;
  const details = invalid.map((line) => `  INVALID ${line}`);
  if (options.details > 0) {
    for (const list of ["pagesToCheck", "brokenLinks", "missingImages", "skipped"]) {
      const counts = new Map();
      for (const { detail, message } of report[list].items) {
        const key = list === "pagesToCheck" ? detail : list === "skipped" ? message : `${detail}  (${message})`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, options.details);
      if (top.length > 0) details.push(`  ${list} (${report[list].count})`, ...top.map(([detail, count]) => `    ${count} × ${detail}`));
    }
    if (live) details.push(...live.missing.slice(0, options.details).map((url) => `  not in the import: ${url}`));
  }
  return {
    repository: name,
    tool: site.tool,
    pages: site.pages.length,
    invalid: invalid.length,
    check: report.pagesToCheck.count,
    links: report.brokenLinks.count,
    images: `${report.imageCount}/${report.missingImages.count}`,
    redirects: report.redirectCount,
    sections: site.sections.length,
    time,
    memory: `${Math.round(heap / 1024 / 1024)}MB`,
    live: live ? `${live.found}/${live.total}` : "",
    details,
  };
}

function compareUrls(site, sitemap, siteUrl) {
  const old = new Set(site.oldUrls.map((url) => url.toLowerCase()));
  const prefix = siteUrl.replace(/\/$/, "");
  const live = [...sitemap.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)]
    .map((match) => match[1])
    .filter((url) => url === prefix || url.startsWith(`${prefix}/`))
    .map((url) => decodeURI(url.slice(prefix.length)).replace(/\/$/, "") || "/");
  const missing = live.filter((url) => !old.has(url.toLowerCase()) && url !== "/");
  return { total: live.length, found: live.length - missing.length, missing };
}

function writeSite(folder, site) {
  for (const page of site.pages) {
    const file = join(folder, `${page.href === "/" ? "index" : page.href.slice(1)}.mdx`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, page.content);
  }
  const { pages, ...rest } = site;
  writeFileSync(join(folder, "result.json"), JSON.stringify({ ...rest, pages: pages.map(({ content: _content, ...page }) => page) }, null, 1));
}

function readRepository(path, isText, isImage) {
  const files = {};
  const images = {};
  const otherFiles = [];
  const isFolder = !existsSync(join(path, "HEAD")) || existsSync(join(path, ".git"));
  for (const file of isFolder ? walk(path) : []) {
    const name = relative(path, file);
    if (isText(name)) files[name] = readFileSync(file, "utf8");
    else if (isImage(name)) images[name] = statSync(file).size;
    else otherFiles.push(name);
  }
  if (isFolder && !existsSync(join(path, ".git"))) return { files, images, otherFiles };

  // A sparse checkout, or one without images: git knows the rest.
  const wanted = [];
  for (const { name, hash } of listGit(path)) {
    if (isText(name) && files[name] === undefined) wanted.push({ name, hash });
    else if (isImage(name)) images[name] ??= UNKNOWN_IMAGE_BYTES;
    else if (!isText(name)) otherFiles.push(name);
  }
  const output = git(path, ["cat-file", "--batch"], wanted.map(({ hash }) => hash).join("\n"));
  let offset = 0;
  for (const { name } of wanted) {
    const end = output.indexOf(10, offset);
    const header = output.toString("utf8", offset, end);
    offset = end + 1;
    if (header.endsWith("missing")) continue;
    const size = Number(header.split(" ")[2]);
    files[name] = output.toString("utf8", offset, offset + size);
    offset += size + 1;
  }
  return { files, images, otherFiles };
}

function listGit(path) {
  return git(path, ["ls-tree", "-r", "-z", "HEAD"], "")
    .toString("utf8")
    .split("\0")
    .flatMap((line) => {
      const match = /^\d+ blob (\w+)\t(.+)$/s.exec(line);
      return match ? [{ hash: match[1], name: match[2] }] : [];
    });
}

function git(path, args, input) {
  return execFileSync("git", ["-C", path, "-c", "core.hooksPath=/dev/null", ...args], {
    input,
    maxBuffer: 2 ** 31 - 1,
    // A partial clone must not fetch.
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
  });
}

function* walk(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== ".git" && entry.name !== "node_modules") yield* walk(path);
    } else if (entry.isFile()) yield path;
  }
}
