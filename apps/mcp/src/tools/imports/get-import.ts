import { docsImportSchema } from "@doxahq/contracts/docs-import";
import { z } from "zod";
import { ToolNotFoundError } from "../../errors";
import { defineMcpTool } from "../../tool-definition";
import { READ_ONLY_ANNOTATIONS } from "../shared";
import { forAgent } from "./import-state";

export const getImportTool = defineMcpTool({
  name: "get_import",
  title: "Get import",
  description:
    "Returns one docs import of the user: its status, the site address, the error, the old URLs that open no page, and a report. The report lists the first 20 entries of each kind: pages to check, broken links, missing images, and parts that were left out. An import from the address of a docs site also has a comparison of each page with the live page. It starts when the import is ready and takes some minutes. It lists the first 20 pages that differ, with both addresses.",
  scope: "projects:read",
  cost: "read",
  annotations: READ_ONLY_ANNOTATIONS,
  input: z.object({ importId: z.uuid().describe("The import ID, from import_docs.") }).strict(),
  output: z.object({ import: docsImportSchema }).strict(),
  async run(context, input) {
    const found = await context.services.imports.findOwn({
      id: input.importId,
      userId: context.actor.principal.userId,
    });
    if (!found) throw new ToolNotFoundError("Import", "Use the id that import_docs returned.");
    // The report names pages, so a connection for some projects reads only theirs.
    // A failed import has no project any more.
    if (found.projectId) await context.authorize(found.projectId, "project.read");
    return { import: forAgent(found) };
  },
});
